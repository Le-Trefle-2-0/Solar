import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {broadcast} from '../../lib/broadcast.js';
import {findDirectParticipants, isDirectChannel, otherParticipant} from '../../lib/directMessages.js';
import {limitPerMinute} from '../../lib/rateLimit.js';
import {pushDirectCall} from '../../lib/push.js';
import {closeVoiceRoom} from '../../lib/voiceControl.js';

/**
 * Calls in a private conversation. The audio runs on the voice service, in the conversation's
 * "direct" room (internalVoice.ts lets its two members in); here, only the ringing: the caller
 * joins the room and rings, the other member's tabs show the call, which they answer (joining
 * the room) or decline. Every step goes to both members' own connections as "directCall", so
 * that each of their tabs stops ringing when one of them answers, and the caller hears the reply.
 * A page opened while a call rings (after the phone's notice, a reload) asks for it: the calls
 * ringing are kept here for RING_MS, in this process (one API process, as deployed).
 */

export const CALL_STATES = ['ringing', 'answered', 'declined', 'cancelled', 'missed', 'ended'] as const;
export type CallState = typeof CALL_STATES[number];

export interface DirectCallDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    findParticipants: (channelId: string) => Promise<string[]>;
    findUser: (userId: string) => Promise<{id: string; name: string; displayUsername: string | null; image: string | null} | null>;
    notify: (userId: string, data: unknown) => Promise<void>;
    /** Phone and desktop notice for the one called, quiet in Do Not Disturb */
    push: (recipientId: string, callerName: string, channelId: string) => void;
    /** Hangs up for both: the voice room is closed */
    closeRoom: (channelId: string) => Promise<void>;
}

const defaultDeps: DirectCallDeps = {
    authenticate,
    findParticipants: findDirectParticipants,
    findUser: (userId) => prisma.user.findUnique({where: {id: userId}, select: {id: true, name: true, displayUsername: true, image: true}}),
    notify: (userId, data) => broadcast(null, 'directCall', data, {userId}),
    push: pushDirectCall,
    closeRoom: (channelId) => closeVoiceRoom('direct', channelId),
};

const CHANNEL_RE = /^[A-Za-z0-9_-]{1,64}$/;
/** A little longer than the web app lets a call ring (RING_FOR_MS) */
export const RING_MS = 50_000;

type Ring = {to: string; data: {channelId: string; state: 'ringing'; from: {id: string; name: string; image: string | null}; at: number}};

export async function registerDirectCallRoutes(app: FastifyInstance, deps: DirectCallDeps = defaultDeps, now = () => Date.now()) {
    /** The calls ringing, by conversation */
    const ringing = new Map<string, Ring>();

    // The calls ringing for me now
    app.get('/v1/voice/direct/ringing', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const t = now();
        for (const [channelId, ring] of ringing) if (t - ring.data.at > RING_MS) ringing.delete(channelId);
        return reply.send({calls: [...ringing.values()].filter(r => r.to === userId).map(r => r.data)});
    });

    // A step of a call: "ringing" (the caller, once in the room), "answered" or "declined" (the
    // one called), "cancelled" (the caller hangs up before an answer), "missed" (nobody answered
    // in time), "ended" (either hangs up for both).
    app.post('/v1/voice/direct', limitPerMinute(30), async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        const body = (req.body ?? {}) as {channelId?: unknown; state?: unknown};
        const {channelId, state} = body;
        if (typeof channelId !== 'string' || !CHANNEL_RE.test(channelId) || !isDirectChannel(channelId)) {
            return reply.status(400).send({error: 'invalid_channel'});
        }
        if (!CALL_STATES.includes(state as CallState)) return reply.status(400).send({error: 'invalid_state'});

        const participants = await deps.findParticipants(channelId);
        if (!participants.includes(userId)) return reply.status(403).send('forbidden');
        const otherId = otherParticipant(participants, userId);
        if (!otherId) return reply.status(403).send('forbidden');

        const user = await deps.findUser(userId);
        if (!user) return reply.status(403).send('forbidden');
        const from = {id: user.id, name: user.displayUsername || user.name, image: user.image};
        const data = {channelId, state, from, at: now()};
        if (state === 'ringing') ringing.set(channelId, {to: otherId, data: {...data, state}});
        else ringing.delete(channelId);

        // Told before the room closes: the other side then knows it was hung up, and stays quiet
        await Promise.all([deps.notify(otherId, data), deps.notify(userId, data)]);
        if (state === 'ended') await deps.closeRoom(channelId);
        if (state === 'ringing') deps.push(otherId, from.name, channelId);
        return reply.send({success: true});
    });
}
