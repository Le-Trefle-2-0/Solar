import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {broadcast} from '../../lib/broadcast.js';
import {neutralizeHtml} from '../../lib/sanitize.js';
import {presenceDefaultDeps} from './presence.js';
import type {PlanningEvent} from '../../lib/presence.js';
import {isOpenRequest, requestRefusal, ticketReference, type SpectateRow} from '../../lib/spectate.js';
import {pushSpectateApproved, pushSpectateRequested} from '../../lib/push.js';
import {activeManagerIds, canBeManager} from '../../lib/activeManagers.js';

/**
 * "Observer les écoutes" (#335): volunteers in training ask from the permanence's channel; the
 * active manager of the permanence approves once, or refuses. The trainee then reads every open
 * écoute of the permanence, read-only, until they stop, a manager stops it, or the permanence
 * ends. The permanence's chat says who observes, never the écoutes themselves.
 */

export type SpectateRequestRow = SpectateRow & {userName: string; createdAt: Date};

export interface SpectateDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    currentPermanence: (now: Date) => Promise<PlanningEvent | null>;
    /** Active managers of the permanence (lib/activeManagers.ts) */
    managerIds: () => Promise<string[]>;
    /** The user's requests still pending or approved, newest first. */
    requestsOfUser: (userId: string) => Promise<SpectateRequestRow[]>;
    /** Requests still pending or approved, of every trainee, oldest first. */
    liveRequests: () => Promise<SpectateRequestRow[]>;
    findRequest: (id: string) => Promise<SpectateRequestRow | null>;
    create: (eventId: string, userId: string) => Promise<void>;
    update: (id: string, data: {status: string; decidedById?: string; decidedAt?: Date; endedAt?: Date}) => Promise<void>;
    /** How many écoutes are open now (waiting or in progress): what a trainee would observe. */
    openTicketCount: () => Promise<number>;
    userName: (userId: string) => Promise<string | null>;
    /** A message in the permanence's chat, by `authorId`, for every member. */
    postInPermanence: (channelId: string, authorId: string, content: string) => Promise<void>;
    notify: (room: string | null, event: string, data: unknown) => Promise<void>;
    /** Phones: the managers on duty for a request, the trainee once approved */
    push?: {requested: (name: string) => void; approved: (userId: string, permanenceChannelId: string) => void};
}

const requestSelect = {
    id: true, eventId: true, userId: true, status: true, createdAt: true,
    user: {select: {name: true, displayUsername: true}},
    ticket: {select: {id: true, channelId: true, statusName: true}},
} as const;

const toRow = (r: any): SpectateRequestRow => ({
    id: r.id, eventId: r.eventId, userId: r.userId, status: r.status, createdAt: r.createdAt,
    userName: r.user?.displayUsername || r.user?.name || 'Bénévole',
    ticket: r.ticket,
});

/** Pseudos only: the chat of a permanence is for every member. */
const pseudo = async (userId: string) => {
    const user = await prisma.user.findUnique({where: {id: userId}, select: {name: true, displayUsername: true}});
    return user ? user.displayUsername || user.name : null;
};

export const spectateDefaultDeps: SpectateDeps = {
    push: {requested: pushSpectateRequested, approved: pushSpectateApproved},
    authenticate,
    getPermissions: getUserPermissions,
    currentPermanence: presenceDefaultDeps.currentPermanence,
    managerIds: () => activeManagerIds(),
    requestsOfUser: async (userId) => (await prisma.spectateRequest.findMany({
        where: {userId, status: {in: ['pending', 'approved']}},
        orderBy: {createdAt: 'desc'},
        select: requestSelect,
    })).map(toRow),
    liveRequests: async () => (await prisma.spectateRequest.findMany({
        where: {status: {in: ['pending', 'approved']}},
        orderBy: {createdAt: 'asc'},
        select: requestSelect,
    })).map(toRow),
    findRequest: async (id) => {
        const r = await prisma.spectateRequest.findUnique({where: {id}, select: requestSelect});
        return r ? toRow(r) : null;
    },
    create: async (eventId, userId) => {
        await prisma.spectateRequest.create({data: {eventId, userId}});
    },
    update: async (id, data) => {
        await prisma.spectateRequest.update({where: {id}, data});
    },
    openTicketCount: () => prisma.ticket.count({where: {statusName: {in: ['waiting', 'started']}}}),
    userName: pseudo,
    postInPermanence: async (channelId, authorId, content) => {
        const [saved, author] = await Promise.all([
            prisma.message.create({
                data: {userId: authorId, channelId, content: Buffer.from(content, 'utf8'), createdAt: new Date()},
                select: {id: true, createdAt: true},
            }),
            prisma.user.findUnique({where: {id: authorId}, select: {id: true, name: true, displayUsername: true, image: true, role: true}}),
        ]);
        await broadcast(channelId, 'message', {
            id: saved.id,
            author: {id: authorId, name: author?.displayUsername || author?.name || 'Solar', image: author?.image ?? null, role: author?.role ?? null},
            content,
            timestamp: saved.createdAt.getTime(),
            channel: {id: channelId},
            reactions: [],
            replyID: null,
            edited: false,
        });
    },
    notify: (room, event, data) => broadcast(room, event, data),
};

export async function registerSpectateRoutes(app: FastifyInstance, deps: SpectateDeps = spectateDefaultDeps) {
    async function actor(req: any, reply: any) {
        const userId = await deps.authenticate(req);
        if (!userId) {
            reply.status(401).send('unauthorized');
            return null;
        }
        return {userId, permissions: await deps.getPermissions(userId)};
    }

    /** Requests of an earlier permanence, or approved on an écoute now ended, are over: closed as they are met. */
    async function settle(rows: SpectateRequestRow[], currentEventId: string | null) {
        const open: SpectateRequestRow[] = [];
        for (const r of rows) {
            if (isOpenRequest(r, currentEventId)) open.push(r);
            else await deps.update(r.id, {status: 'ended', endedAt: new Date()});
        }
        return open;
    }

    const describe = (r: SpectateRequestRow) => ({
        id: r.id,
        status: r.status,
        user: {id: r.userId, name: r.userName},
        createdAt: r.createdAt.toISOString(),
        // Older approvals: one écoute; otherwise every open écoute of the permanence
        ticket: r.ticket?.channelId ? {channelId: r.ticket.channelId, reference: ticketReference(r.ticket.id)} : null,
    });

    /** An active manager of the permanence, with a role that still lets them assign écoutes. */
    const isManager = async (me: {userId: string; permissions: string[]}) =>
        canBeManager(me.permissions) && (await deps.managerIds()).includes(me.userId);

    /** In the permanence's chat (#335), so the volunteers listening are not disturbed. */
    async function announce(permanence: PlanningEvent | null, authorId: string, text: string) {
        if (!permanence) return;
        await deps.postInPermanence(permanence.channelID, authorId, neutralizeHtml(text));
    }

    async function changed(followed = false) {
        await deps.notify(null, 'spectateUpdate', {});
        // The trainee follows every open écoute, or no longer: sockets and sidebars sync again
        if (followed) await deps.notify(null, 'permissionsUpdate', {});
    }

    app.get('/v1/permanence/spectate', async (req, reply) => {
        const me = await actor(req, reply);
        if (!me) return;
        const permanence = await deps.currentPermanence(new Date());
        const canRequest = hasPermission(me.permissions, 'tickets.spectate');
        const mine = canRequest ? (await settle(await deps.requestsOfUser(me.userId), permanence?.id ?? null))[0] ?? null : null;
        const body = {
            permanence: permanence ? {id: permanence.id, channelId: permanence.channelID} : null,
            me: {canRequest, request: mine ? describe(mine) : null},
            manage: null as unknown,
        };
        if (!(await isManager(me))) return reply.send(body);

        const [requests, openTickets] = await Promise.all([
            deps.liveRequests().then(rows => settle(rows, permanence?.id ?? null)),
            deps.openTicketCount(),
        ]);
        body.manage = {requests: requests.map(describe), openTickets};
        return reply.send(body);
    });

    // Asked from the permanence's channel, during a permanence
    app.post('/v1/permanence/spectate', async (req, reply) => {
        const me = await actor(req, reply);
        if (!me) return;
        const permanence = await deps.currentPermanence(new Date());
        const open = await settle(await deps.requestsOfUser(me.userId), permanence?.id ?? null);
        const refusal = requestRefusal({
            permissions: me.permissions,
            permanenceChannelId: permanence?.channelID ?? null,
            channelId: (req.body as {channelId?: unknown} | undefined)?.channelId,
            hasOpenRequest: open.length > 0,
        });
        if (refusal === 'forbidden') return reply.status(403).send({error: refusal});
        if (refusal) return reply.status(409).send({error: refusal});
        await deps.create(permanence!.id, me.userId);
        await changed();
        deps.push?.requested((await deps.userName(me.userId)) ?? 'Un·e bénévole');
        return reply.send({success: true});
    });

    // Approved once: every open écoute of the permanence, read-only (#335)
    app.post('/v1/permanence/spectate/:id/approve', async (req, reply) => {
        const me = await actor(req, reply);
        if (!me) return;
        if (!(await isManager(me))) return reply.status(403).send({error: 'forbidden'});
        const permanence = await deps.currentPermanence(new Date());
        const request = await deps.findRequest((req.params as {id: string}).id);
        if (!request || request.status !== 'pending' || !isOpenRequest(request, permanence?.id ?? null)) {
            return reply.status(409).send({error: 'not_pending'});
        }
        // The trainee may have lost the permission since asking
        if (!hasPermission(await deps.getPermissions(request.userId), 'tickets.spectate')) {
            return reply.status(409).send({error: 'not_allowed'});
        }

        await deps.update(request.id, {status: 'approved', decidedById: me.userId, decidedAt: new Date()});
        await changed(true);
        const manager = (await deps.userName(me.userId)) ?? 'un·e responsable';
        await announce(permanence, me.userId, `${request.userName} (bénévole en formation) observe les écoutes de la permanence en lecture seule, avec l'accord de ${manager}.`);
        if (permanence) deps.push?.approved(request.userId, permanence.channelID);
        return reply.send({success: true});
    });

    app.post('/v1/permanence/spectate/:id/refuse', async (req, reply) => {
        const me = await actor(req, reply);
        if (!me) return;
        if (!(await isManager(me))) return reply.status(403).send({error: 'forbidden'});
        const request = await deps.findRequest((req.params as {id: string}).id);
        if (!request || request.status !== 'pending') return reply.status(409).send({error: 'not_pending'});
        await deps.update(request.id, {status: 'refused', decidedById: me.userId, decidedAt: new Date()});
        await changed();
        return reply.send({success: true});
    });

    // Cancelling a request, or stopping an observation: the trainee, or an active manager
    app.post('/v1/permanence/spectate/:id/end', async (req, reply) => {
        const me = await actor(req, reply);
        if (!me) return;
        const request = await deps.findRequest((req.params as {id: string}).id);
        // Same answer for "missing" and "not yours"
        if (!request || (request.userId !== me.userId && !(await isManager(me)))) return reply.status(404).send({error: 'not_found'});
        const permanence = await deps.currentPermanence(new Date());
        if (!isOpenRequest(request, permanence?.id ?? null)) {
            if (request.status === 'approved' || request.status === 'pending') await deps.update(request.id, {status: 'ended', endedAt: new Date()});
            return reply.status(409).send({error: 'not_open'});
        }
        const observing = request.status === 'approved';
        await deps.update(request.id, {status: 'ended', endedAt: new Date()});
        await changed(observing);
        if (observing) {
            const by = request.userId === me.userId ? '' : ` (arrêté par ${(await deps.userName(me.userId)) ?? 'un·e responsable'})`;
            await announce(permanence, me.userId, `${request.userName} n'observe plus les écoutes de la permanence${by}.`);
        }
        return reply.send({success: true});
    });
}
