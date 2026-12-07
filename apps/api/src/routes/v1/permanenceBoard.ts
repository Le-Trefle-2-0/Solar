import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions} from '../../lib/permissions.js';
import {activeManagerIds, canBeManager} from '../../lib/activeManagers.js';

/**
 * "Suivi de permanence" (#338): the active manager runs the permanence from one board. Every
 * open écoute (waiting, in progress, waiting for its transmission) with how long it has been open
 * and how long its call has lasted, its volunteer, and its last messages to read at a glance.
 * For the active managers of the permanence only (#334), who may read every écoute anyway (#333).
 */

/** How many of the last messages of each écoute the board shows. */
export const LAST_MESSAGES = 3;
/** Long messages are cut: the board is a glance, the écoute is a click away. */
export const PREVIEW_LENGTH = 280;

export type BoardTicket = {
    id: number;
    channelId: string;
    statusName: string;
    source: string;
    createdAt: Date;
    /** The écoute's last change: for one ended, about when it ended */
    updatedAt?: Date;
    voice: boolean;
    voiceStartedAt: Date | null;
    assignedUserId: string | null;
    volunteerName: string | null;
};

export type BoardMessage = {
    id: number;
    channelId: string;
    createdAt: Date;
    /** null: the person listened to (visitor or Discord user) */
    userId: string | null;
    authorName: string | null;
    content: string;
    internal: boolean;
};

export interface PermanenceBoardDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    managerIds: () => Promise<string[]>;
    openTickets: () => Promise<BoardTicket[]>;
    /** The last `take` messages of each of these channels, newest first. */
    lastMessages: (channelIds: string[], take: number) => Promise<BoardMessage[]>;
}

export const permanenceBoardDefaultDeps: PermanenceBoardDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    managerIds: () => activeManagerIds(),
    openTickets: async () => (await prisma.ticket.findMany({
        where: {statusName: {in: ['waiting', 'started', 'closed']}, channelId: {not: null}},
        orderBy: {createdAt: 'asc'},
        select: {
            id: true, channelId: true, statusName: true, source: true, createdAt: true, updatedAt: true, voice: true, voiceStartedAt: true,
            assignedUserId: true, user: {select: {name: true, displayUsername: true}},
        },
    })).map(t => ({
        id: t.id, channelId: t.channelId!, statusName: t.statusName, source: t.source, createdAt: t.createdAt, updatedAt: t.updatedAt,
        voice: t.voice, voiceStartedAt: t.voiceStartedAt, assignedUserId: t.assignedUserId,
        volunteerName: t.user ? t.user.displayUsername || t.user.name : null,
    })),
    lastMessages: async (channelIds, take) => {
        const lists = await Promise.all(channelIds.map(channelId => prisma.message.findMany({
            where: {channelId},
            orderBy: {createdAt: 'desc'},
            take,
            select: {
                id: true, channelId: true, createdAt: true, userId: true, content: true, internal: true,
                user: {select: {name: true, displayUsername: true}},
            },
        })));
        return lists.flat().map(m => ({
            id: m.id, channelId: m.channelId, createdAt: m.createdAt, userId: m.userId, internal: m.internal,
            authorName: m.user ? m.user.displayUsername || m.user.name : null,
            content: Buffer.from(m.content).toString('utf8'),
        }));
    },
};

const preview = (text: string) => text.length > PREVIEW_LENGTH ? `${text.slice(0, PREVIEW_LENGTH - 1)}…` : text;

export async function registerPermanenceBoardRoutes(app: FastifyInstance, deps: PermanenceBoardDeps = permanenceBoardDefaultDeps) {
    app.get('/v1/permanence/board', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        // Not the other managers, who are listeners today: the same answer whether or not écoutes are open
        if (!canBeManager(await deps.getPermissions(userId)) || !(await deps.managerIds()).includes(userId)) {
            return reply.status(403).send({error: 'not_active_manager'});
        }
        const tickets = await deps.openTickets();
        const messages = tickets.length ? await deps.lastMessages(tickets.map(t => t.channelId), LAST_MESSAGES) : [];
        return reply.send({
            tickets: tickets.map(t => ({
                id: t.id,
                reference: String(t.id).padStart(5, '0'),
                channelId: t.channelId,
                statusName: t.statusName,
                source: t.source,
                createdAt: t.createdAt.toISOString(),
                // Ended, waiting for its transmission: about since when (its last change)
                endedAt: t.statusName === 'closed' && t.updatedAt ? t.updatedAt.toISOString() : null,
                // The call's duration (#336): only while the écoute is a call
                callStartedAt: t.voice && t.voiceStartedAt ? t.voiceStartedAt.toISOString() : null,
                volunteer: t.assignedUserId ? {id: t.assignedUserId, name: t.volunteerName ?? 'Bénévole'} : null,
                // Oldest first, as in the écoute
                lastMessages: messages
                    .filter(m => m.channelId === t.channelId)
                    .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime())
                    .map(m => ({
                        id: m.id,
                        at: m.createdAt.toISOString(),
                        author: m.internal ? 'note' : m.userId === null || m.userId === 'guest' || m.userId.startsWith('guest_') ? 'person' : 'team',
                        name: m.userId && !m.internal ? m.authorName : null,
                        content: preview(m.content),
                    })),
            })),
        });
    });
}
