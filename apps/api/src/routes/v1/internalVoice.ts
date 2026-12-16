import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {isInternal} from '../../lib/internalAuth.js';
import {getActor} from '../../lib/permissions.js';
import {hasPermission} from '../../lib/roleAssignment.js';
import {getChannelAccess, isPermanenceChannel, VOLUNTEERS_CHANNEL_ID} from '../../lib/channelAccess.js';
import {verifyVoiceToken} from '../../lib/voiceToken.js';
import {isDirectChannel} from '../../lib/directMessages.js';
import {isSessionActive} from '../../lib/sessions.js';
import {canListenIn} from '../../lib/voiceSupport.js';
import {findInterview, handlesApplications, type InterviewRoom, isCallOpen} from '../../lib/recruitmentInterviews.js';

/**
 * Who may join a voice room (asked by the voice service, Bearer INTERNAL_API_SECRET):
 * - permanence room: every signed-in member, like the permanence's text channel; the
 *   volunteers' chat ("Chat bénévoles") has one too, open the same way;
 * - ticket room (one to one): the volunteer handling the ticket (tickets.launch_voice and
 *   write access) and the visitor holding a voice token for it, only while the ticket is a
 *   voice ticket in progress. Supervisors see the call's state, they do not join it, unless the
 *   volunteer asks for support: a manager on duty or a holder of tickets.voice_support may then
 *   listen in ("support"), without a microphone, and the person is not told (lib/voiceSupport.ts);
 * - direct room (a call in a private conversation): its two members only, never a visitor;
 * - interview room (a recruitment interview, channelId: the slot's id): those who handle that
 *   recruitment's applications, and the person who booked it with a voice token for the slot,
 *   from 15 minutes before to 30 minutes after its planned end.
 */

export type VoiceRoom = {type: 'permanence' | 'ticket' | 'direct' | 'interview'; channelId: string};
export type VoiceGrant = {allowed: true; role: 'volunteer' | 'visitor' | 'support'; userId: string | null; name: string} | {allowed: false; reason: string};

export interface InternalVoiceDeps {
    isInternal: (req: any) => boolean;
    findUser: (userId: string) => Promise<{id: string; name: string; displayUsername: string | null; banned: boolean | null} | null>;
    getPermissions: (userId: string) => Promise<string[] | null>;
    /** The Better Auth session behind the volunteer's JWT is still open (#276). */
    isSessionActive: (sid: unknown, userId: string) => Promise<boolean>;
    canWrite: (userId: string, channelId: string) => Promise<boolean>;
    isPermanenceChannel: (channelId: string) => Promise<boolean>;
    findTicket: (channelId: string) => Promise<{voice: boolean; statusName: string; voiceSupportAt?: Date | null} | null>;
    /** A manager on duty, or a holder of tickets.voice_support */
    canListenIn: (userId: string, permissions: string[]) => Promise<boolean>;
    findInterview: (slotId: string) => Promise<InterviewRoom | null>;
    secret: () => string;
    now: () => number;
}

const defaultDeps: InternalVoiceDeps = {
    isInternal,
    findUser: (userId) => prisma.user.findUnique({
        where: {id: userId},
        select: {id: true, name: true, displayUsername: true, banned: true},
    }),
    getPermissions: async (userId) => (await getActor(userId))?.permissions ?? null,
    isSessionActive,
    canWrite: async (userId, channelId) => (await getChannelAccess(userId, channelId)).write,
    isPermanenceChannel,
    findTicket: (channelId) => prisma.ticket.findUnique({where: {channelId}, select: {voice: true, statusName: true, voiceSupportAt: true}}),
    canListenIn,
    findInterview,
    secret: () => process.env.WS_GUEST_SECRET!,
    now: () => Date.now(),
};

const CHANNEL_RE = /^[A-Za-z0-9_-]{1,64}$/;

export async function authorizeVoice(deps: InternalVoiceDeps, body: unknown): Promise<VoiceGrant> {
    const b = (body ?? {}) as {room?: {type?: unknown; channelId?: unknown}; userId?: unknown; sid?: unknown; token?: unknown; support?: unknown};
    const type = b.room?.type;
    const channelId = b.room?.channelId;
    if ((type !== 'permanence' && type !== 'ticket' && type !== 'direct' && type !== 'interview') || typeof channelId !== 'string' || !CHANNEL_RE.test(channelId)) {
        return {allowed: false, reason: 'invalid_room'};
    }

    // Signed-in volunteer
    if (typeof b.userId === 'string' && b.userId && b.userId.length <= 128) {
        const user = await deps.findUser(b.userId);
        // getPermissions is null for a banned account or one with missing documents (getActor)
        const perms = user && !user.banned ? await deps.getPermissions(user.id) : null;
        if (!user || !perms) return {allowed: false, reason: 'unknown_user'};
        // Signed out since connecting: the session is gone (#276)
        if (!(await deps.isSessionActive(b.sid, user.id))) return {allowed: false, reason: 'session_ended'};
        const name = user.displayUsername || user.name;

        if (type === 'permanence') {
            // The volunteers' chat has the same open voice channel as a permanence
            if (channelId !== VOLUNTEERS_CHANNEL_ID && !(await deps.isPermanenceChannel(channelId))) {
                return {allowed: false, reason: 'not_a_permanence'};
            }
            return {allowed: true, role: 'volunteer', userId: user.id, name};
        }

        if (type === 'interview') {
            if (b.support === true) return {allowed: false, reason: 'forbidden'};
            const interview = await deps.findInterview(channelId);
            if (!interview || !handlesApplications(perms, user.id, interview.responsableIds)) return {allowed: false, reason: 'forbidden'};
            if (!interview.applicationId || interview.withdrawn || !isCallOpen(interview, deps.now())) return {allowed: false, reason: 'no_voice_call'};
            return {allowed: true, role: 'volunteer', userId: user.id, name};
        }

        if (type === 'direct') {
            // Write access to a "dm-" channel is its two members' only (channelAccess.ts)
            if (!isDirectChannel(channelId) || !(await deps.canWrite(user.id, channelId))) return {allowed: false, reason: 'forbidden'};
            return {allowed: true, role: 'volunteer', userId: user.id, name};
        }

        const ticket = await deps.findTicket(channelId);
        if (!ticket?.voice || ticket.statusName !== 'started') return {allowed: false, reason: 'no_voice_call'};
        // Listening in: only while the volunteer asks for support
        if (b.support === true) {
            if (!ticket.voiceSupportAt) return {allowed: false, reason: 'no_support_request'};
            if (!(await deps.canListenIn(user.id, perms))) return {allowed: false, reason: 'forbidden'};
            return {allowed: true, role: 'support', userId: user.id, name};
        }
        if (!hasPermission(perms, 'tickets.launch_voice')) return {allowed: false, reason: 'forbidden'};
        if (!(await deps.canWrite(user.id, channelId))) return {allowed: false, reason: 'forbidden'};
        return {allowed: true, role: 'volunteer', userId: user.id, name};
    }

    // Visitor with a voice token: ticket and interview rooms only
    if (b.token !== undefined) {
        // Listening in is for members only
        if ((type !== 'ticket' && type !== 'interview') || b.support === true) return {allowed: false, reason: 'forbidden'};
        if (!verifyVoiceToken(deps.secret(), b.token, deps.now()) || (b.token as {channelId: string}).channelId !== channelId) {
            return {allowed: false, reason: 'invalid_token'};
        }
        if (type === 'interview') {
            // A token for the slot is only issued to the person who booked it (POST /v1/recruitment/interview-token)
            const interview = await deps.findInterview(channelId);
            if (!interview?.applicationId || interview.withdrawn || !isCallOpen(interview, deps.now())) return {allowed: false, reason: 'no_voice_call'};
            return {allowed: true, role: 'visitor', userId: null, name: interview.firstName};
        }
        const ticket = await deps.findTicket(channelId);
        if (!ticket?.voice || ticket.statusName !== 'started') return {allowed: false, reason: 'no_voice_call'};
        return {allowed: true, role: 'visitor', userId: null, name: 'Visiteur'};
    }

    return {allowed: false, reason: 'no_identity'};
}

export async function registerInternalVoiceRoutes(app: FastifyInstance, deps: InternalVoiceDeps = defaultDeps) {
    app.post('/v1/internal/voice/authorize', async (req, reply) => {
        if (!deps.isInternal(req)) return reply.status(401).send({error: 'unauthorized'});
        return reply.send(await authorizeVoice(deps, req.body));
    });
}
