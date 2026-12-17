import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {broadcast} from '../../lib/broadcast.js';
import {verifyWidgetSession} from '../../lib/widgetSession.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {canAccessTicket, OBSERVABLE_TICKET_STATUSES} from '../../lib/channelAccess.js';
import {activeManagerIds, canBeManager, watchingTraineeIds, withOwner} from '../../lib/activeManagers.js';
import {getOwnerId} from '../../lib/permissions.js';
import {publicTicket} from '../../lib/publicTicket.js';
import {limitPerMinute} from '../../lib/rateLimit.js';
import {archiveNote, canArchiveWithoutTransmission, closeTicket, broadcastStatusUpdate} from '../../lib/ticketClosing.js';
import {assignRefusal, canHandleTickets} from '../../lib/presence.js';
import {assignmentContext} from './presence.js';
import {pushTicketAssigned} from '../../lib/push.js';
import {endVoiceCall} from '../../lib/voiceControl.js';
import {unreadEcoutes} from '../../lib/unread.js';
import {historyViewer, mayOpenEndedTicket, type HistoryViewer} from '../../lib/ticketHistoryAccess.js';

export interface TicketsRouteDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    getPermissions: (userId: string) => Promise<string[]>;
    findTicketByChannelId: (channelId: string) => Promise<{assignedUserId: string | null} | null>;
    findTicketById: (id: number) => Promise<{assignedUserId: string | null; channelId: string | null; statusName: string; createdAt?: Date; updatedAt?: Date} | null>;
    updateTicket: (id: number, data: {categories?: string[]; feedback?: object}) => Promise<unknown>;
    /** Active managers of the permanence (lib/activeManagers.ts) */
    managerIds?: () => Promise<string[]>;
    /** An ended écoute (waiting for its transmission, or archived), for the history */
    findEndedTicket?: (channelId: string) => Promise<{id: number; assignedUserId: string | null; createdAt: Date; updatedAt: Date; discordUserID: string; metadata?: unknown; [key: string]: unknown} | null>;
    /** Whose ended écoutes a member sees in the history (lib/ticketHistoryAccess.ts) */
    historyViewer?: (userId: string) => Promise<HistoryViewer>;
    /** The owner, who may open every live écoute (lib/activeManagers.ts, ecouteOverseerIds) */
    ownerId?: () => Promise<string | null>;
}

const findEndedTicket = (channelId: string) => prisma.ticket.findFirst({
    where: {channelId, statusName: {in: ['closed', 'commented']}},
    include: {user: {select: {id: true, name: true, displayUsername: true}}},
});

const defaultDeps: TicketsRouteDeps = {
    authenticate,
    getPermissions: getUserPermissions,
    findTicketByChannelId: (channelId) => prisma.ticket.findUnique({where: {channelId}}),
    findTicketById: (id) => prisma.ticket.findUnique({where: {id}}),
    // updatedAt is left alone: the history reads it as the end of the écoute, and editing the
    // categories or the visitor's feedback later made its duration grow
    updateTicket: (id, data) => prisma.ticket.update({where: {id}, data}),
    ownerId: getOwnerId,
};


export async function registerTicketsRoutes(app: FastifyInstance, deps: TicketsRouteDeps = defaultDeps) {
    const managerIds = deps.managerIds ?? (() => activeManagerIds());
    const viewerOf = deps.historyViewer ?? historyViewer;
    /** The active managers and the owner: every live écoute is open to them. */
    const overseerIds = async () => withOwner(await managerIds(), await (deps.ownerId?.() ?? null));
    /** Acting on an écoute (#333): its volunteer, an active manager or the owner. */
    const mayAct = async (perms: string[], assignedUserId: string | null | undefined, userId: string) =>
        canAccessTicket(perms, assignedUserId, userId, await overseerIds());

    // GET /v1/tickets – the écoutes this member may see (#333): every open one for the active
    // managers and the owner; otherwise their own, and, read-only, those a trainee observes
    app.get('/v1/tickets', async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');

        const perms = await getUserPermissions(userId);
        if (!canAccessTicket(perms, null, userId, await overseerIds())) {
            const watching = hasPermission(perms, 'tickets.spectate') && (await watchingTraineeIds()).includes(userId);
            const [tickets, observed] = await Promise.all([
                hasPermission(perms, 'tickets.send_message') ? prisma.ticket.findMany({
                    where: {
                        assignedUserId: userId,
                        statusName: {in: ['started', 'closed']},
                    },
                }) : Promise.resolve([]),
                // Écoutes observed, read-only, by a volunteer in training: only what the list shows.
                // In watch mode, every open écoute of the permanence (#335)
                hasPermission(perms, 'tickets.spectate')
                    ? prisma.ticket.findMany({
                        where: watching
                            ? {statusName: {in: OBSERVABLE_TICKET_STATUSES}, channelId: {not: null}}
                            : {statusName: {in: OBSERVABLE_TICKET_STATUSES}, spectators: {some: {userId, status: 'approved'}}},
                        select: {id: true, channelId: true, statusName: true, voice: true, createdAt: true},
                    })
                    : Promise.resolve([]),
            ]);
            return reply.send({success: true, tickets: [...tickets.map(publicTicket), ...observed.map(t => ({...t, spectating: true}))]});
        }

        const tickets = await prisma.ticket.findMany({
            where: {statusName: {in: ['waiting', 'started', 'closed']}},
        });
        return reply.send({success: true, tickets: tickets.map(publicTicket)});
    });

    // GET /v1/tickets/unread: my écoutes in progress with a message I have not read (the app's icon count)
    app.get('/v1/tickets/unread', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        return reply.send({channelIds: await unreadEcoutes(userId)});
    });

    // GET /v1/tickets/history – list closed/commented tickets
    app.get('/v1/tickets/history', async (req, reply) => {
        const userId = await authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');

        // The ended écoutes with their transmission: never their conversation, which stays with
        // the people of the écoute (#333)
        if (!hasPermission(await getUserPermissions(userId), 'management.ticket_history')) return reply.status(403).send('forbidden');

        const tickets = await prisma.ticket.findMany({
            where: {statusName: {in: ['closed', 'commented']}},
            include: {
                user: {
                    select: {
                        id: true,
                        name: true,
                        displayUsername: true
                    }
                }
            },
            orderBy: {updatedAt: 'desc'}
        });

        // Only the écoutes this member took part in, except for the owner
        const viewer = await viewerOf(userId);
        const history = tickets.filter(t => mayOpenEndedTicket(viewer, t)).map(t => {
            const duration = Math.floor((t.updatedAt.getTime() - t.createdAt.getTime()) / 1000);
            return {
                ...publicTicket(t),
                duration
            };
        });

        return reply.send({success: true, tickets: history});
    });

    // GET /v1/tickets/history/:channelId – one ended écoute with its transmission, for the
    // history: never its conversation, which stays with the people of the écoute (#333)
    app.get('/v1/tickets/history/:channelId', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        if (!hasPermission(await deps.getPermissions(userId), 'management.ticket_history')) return reply.status(403).send('forbidden');
        const {channelId} = req.params as {channelId: string};
        if (typeof channelId !== 'string' || channelId.length > 64) return reply.status(400).send({error: 'invalid_channel'});
        const ticket = await (deps.findEndedTicket ?? findEndedTicket)(channelId);
        // Not one they took part in: as if it did not exist
        if (!ticket || !mayOpenEndedTicket(await viewerOf(userId), ticket)) return reply.status(404).send({success: false, error: 'not_found'});
        return reply.send({
            success: true,
            ticket: {...publicTicket(ticket), duration: Math.floor((ticket.updatedAt.getTime() - ticket.createdAt.getTime()) / 1000)},
        });
    });

    // POST /v1/tickets/assign
    app.post('/v1/tickets/assign', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        // Assigning is for the active managers of the permanence (#334)
        const perms = await deps.getPermissions(userId);
        if (!canBeManager(perms) || !(await managerIds()).includes(userId)) {
            return reply.status(403).send('forbidden');
        }

        const bodySchema = z.object({ticketID: z.number(), assignmentID: z.string()});
        try {
            const {ticketID, assignmentID} = bodySchema.parse((req.body ?? {}) as any);
            const ticket = await prisma.ticket.findUnique({where: {id: ticketID}});
            if (!ticket) return reply.status(400).send('Ticket not found');
            // A closed écoute stays closed: its transcript is final (#266)
            if (ticket.statusName !== 'waiting' && ticket.statusName !== 'started') {
                return reply.status(409).send({success: false, error: 'ticket_closed'});
            }
            const user = await prisma.user.findUnique({where: {id: assignmentID}});
            if (!user) return reply.status(400).send('User not found');
            // The target must be allowed to handle tickets.
            const targetPerms = await deps.getPermissions(user.id);
            if (!canHandleTickets(targetPerms)) {
                return reply.status(400).send('User cannot handle tickets');
            }
            // Present in the current permanence ("Rejoindre la permanence"), one écoute at a time
            const {permanenceOn, present} = await assignmentContext();
            const otherOpenTicket = await prisma.ticket.count({
                where: {assignedUserId: user.id, statusName: 'started', id: {not: ticketID}},
            }) > 0;
            const refusal = assignRefusal({permanenceOn, present: present.has(user.id), otherOpenTicket});
            if (refusal) return reply.status(409).send({success: false, error: refusal});
            const status = await prisma.ticketStatus.findUnique({where: {name: 'started'}});
            if (!status) return reply.status(500).send({success: false, error: 'status_missing'});
            const update = await prisma.ticket.update({
                where: {id: ticketID},
                include: {status: true},
                data: {
                    assignedUserId: user.id,
                    updatedAt: new Date(),
                    statusName: status.name,
                    statusLabel: status.label,
                },
            });
            await broadcastStatusUpdate(ticket.channelId as string, status.id, status.name);
            // A call in progress was the previous volunteer's: it ends (they would stay in it, and
            // the new one could not join); the new volunteer starts it again
            if (ticket.channelId && ticket.voice && ticket.assignedUserId && ticket.assignedUserId !== user.id) {
                await endVoiceCall(ticket.channelId);
            }
            if (ticket.channelId) pushTicketAssigned(ticket.id, ticket.channelId, user.id, userId);
            return reply.send({success: true, update: publicTicket(update)});
        } catch (err) {
            if (err instanceof z.ZodError) return reply.status(400).send({success: false, errors: err.flatten()});
            return reply.status(500).send({success: false, message: 'Internal server error'});
        }
    });

    // POST /v1/tickets/close
    app.post('/v1/tickets/close', async (req, reply) => {
        // By the écoute's channel only: a lookup by Discord user id told any volunteer whether a given
        // Discord account was in an écoute (only the bot closes by user, through its own routes)
        const bodySchema = z.object({
            channelID: z.string().min(1),
            /** Managers, on an écoute nobody was assigned to: archived at once, no transmission. */
            withoutTransmission: z.boolean().optional(),
            reason: z.string().trim().max(500).optional(),
        });

        try {
            const userId = await authenticate(req);
            if (!userId) return reply.status(401).send('unauthorized');

            const user = await prisma.user.findUnique({where: {id: userId}});
            if (!user) return reply.status(401).send('unauthorized');

            // Closing needs tickets.close (#267), on a ticket assigned to you unless you may read them all
            const perms = await deps.getPermissions(userId);
            if (!hasPermission(perms, 'tickets.close')) return reply.status(403).send('forbidden');

            const {channelID, withoutTransmission, reason} = bodySchema.parse((req.body ?? {}) as any);

            const ticket = await prisma.ticket.findFirst({
                where: {channelId: channelID, statusName: {notIn: ['closed', 'commented']}}
            });

            // The same answer whether no open écoute has this channel or it is not the caller's
            if (!ticket || !(await mayAct(perms, ticket.assignedUserId, userId))) {
                return reply.status(404).send({success: false, error: 'Ticket not found or already closed'});
            }

            if (withoutTransmission && !canArchiveWithoutTransmission(perms, ticket.assignedUserId)) {
                return reply.status(403).send({success: false, error: 'assigned_or_not_manager'});
            }

            let update = await closeTicket(ticket, 'volunteer');
            console.log(`[api] Ticket ${ticket.id} closed by ${user.id}`);

            if (withoutTransmission) {
                // Nobody took it in charge: there is nothing to report, it goes straight to the history
                const archived = await prisma.ticketStatus.findUnique({where: {name: 'commented'}});
                if (!archived) return reply.status(500).send({success: false, error: 'status_missing'});
                update = await prisma.ticket.update({
                    where: {id: ticket.id},
                    include: {status: true},
                    data: {
                        statusName: archived.name,
                        statusLabel: archived.label,
                        categories: [],
                        observations: archiveNote(user.displayUsername || user.name, reason),
                    },
                });
                if (ticket.channelId) await broadcastStatusUpdate(ticket.channelId, archived.id, archived.name);
            }

            return reply.send({success: true, update: publicTicket(update)});
        } catch (e) {
            console.error('[api] Error closing ticket:', e);
            if (e instanceof z.ZodError) return reply.status(400).send({success: false, error: e.flatten()});
            req.log.error(e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    // POST /v1/tickets/transmission
    app.post('/v1/tickets/transmission', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        if (!hasPermission(await deps.getPermissions(userId), 'tickets.transmission')) {
            return reply.status(403).send('forbidden');
        }

        const bodySchema = z.object({
            channelID: z.string().min(1).max(64),
            problematic: z.string().max(10_000),
            observations: z.string().max(10_000),
            info: z.string().max(10_000).optional(),
            categories: z.array(z.string().max(100)).max(30).optional(),
        });
        try {
            const {channelID, problematic, observations, info, categories} = bodySchema.parse((req.body ?? {}) as any);
            const ticket = await prisma.ticket.findUnique({where: {channelId: channelID}});
            if (!ticket) return reply.status(400).send({success: false, error: 'No ticket found'});
            // Only the assigned volunteer (or someone who may read every ticket), and only once
            // the ticket waits for its transmission: notes of other tickets stay untouched (#242)
            if (!(await mayAct(await deps.getPermissions(userId), ticket.assignedUserId, userId))) {
                return reply.status(403).send('forbidden');
            }
            if (ticket.statusName !== 'closed') {
                return reply.status(409).send({success: false, error: 'Ticket is not waiting for a transmission'});
            }
            const status = await prisma.ticketStatus.findUnique({where: {name: 'commented'}});
            if (!status) return reply.status(500).send({success: false, error: 'status_missing'});
            const update = await prisma.ticket.update({
                where: {id: ticket.id},
                include: {status: true},
                data: {
                    problematic,
                    observations,
                    info,
                    categories: categories || [],
                    statusName: status.name,
                    statusLabel: status.label,
                },
            });
            await broadcastStatusUpdate(channelID, status.id, status.name);
            // Only what the client needs: no notes, feedback or requester id echoed back
            return reply.send({success: true, update: {id: update.id, statusName: update.statusName, statusLabel: update.statusLabel}});
        } catch (e) {
            if (e instanceof z.ZodError) return reply.status(400).send({success: false, error: e.flatten()});
            req.log.error(e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    // Écoutes from Discord are opened through /v1/bot/tickets (botBridge.ts), by the bot account only (#229)

    // Website écoutes open through /v1/widget/session only, which follows the widget switch and the planning

    // POST /v1/tickets/findBy/channelID
    // For the volunteer of the écoute and the active managers (#333).
    // Lookup is by channelId only: sequential numeric IDs must never be accepted here.
    app.post('/v1/tickets/findBy/channelID', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');

        const bodySchema = z.object({channelID: z.string()});
        try {
            const {channelID} = bodySchema.parse((req.body ?? {}) as any);
            const perms = await deps.getPermissions(userId);
            const ticket = await deps.findTicketByChannelId(channelID);

            // Same answer for "missing" and "not yours", so existence is not disclosed.
            if (!(await mayAct(perms, ticket?.assignedUserId, userId))) {
                return reply.status(403).send('forbidden');
            }

            if (!ticket) {
                return reply.status(404).send({success: false, message: 'No ticket found'});
            }
            return reply.send({success: true, ticket: publicTicket(ticket)});
        } catch (e) {
            console.error('[API] Error in findBy/channelID:', e);
            if (e instanceof z.ZodError) return reply.status(400).send({success: false, error: e.flatten()});
            req.log.error(e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    // POST /v1/tickets/update-categories
    app.post('/v1/tickets/update-categories', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');

        const bodySchema = z.object({
            ticketID: z.number().int().positive(),
            categories: z.array(z.string().max(100)).max(30),
        });

        try {
            const {ticketID, categories} = bodySchema.parse((req.body ?? {}) as any);
            const ticket = await deps.findTicketById(ticketID);
            const perms = await deps.getPermissions(userId);
            // The history sorts ended écoutes by category, without reading them (#333)
            const fromHistory = !!ticket && ['closed', 'commented'].includes(ticket.statusName) && hasPermission(perms, 'management.ticket_history')
                && !!ticket.createdAt && !!ticket.updatedAt
                && mayOpenEndedTicket(await viewerOf(userId), {assignedUserId: ticket.assignedUserId, createdAt: ticket.createdAt, updatedAt: ticket.updatedAt});
            if (!fromHistory && !(await mayAct(perms, ticket?.assignedUserId, userId))) return reply.status(403).send('forbidden');
            if (!ticket) return reply.status(404).send({success: false, error: 'No ticket found'});

            await deps.updateTicket(ticketID, {categories});
            // Not the whole ticket: its notes, feedback and requester id stay out of the answer
            return reply.send({success: true, update: {id: ticketID, categories}});
        } catch (e) {
            if (e instanceof z.ZodError) return reply.status(400).send({success: false, error: e.flatten()});
            req.log.error(e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });

    // POST /v1/tickets/submit-feedback
    // Visitor feedback: the form's fixed choices only, and a tiny body (#243)
    app.post('/v1/tickets/submit-feedback', {...limitPerMinute(10), bodyLimit: 4096}, async (req, reply) => {
        const yesNo = z.enum(['Oui', 'Non']);
        const bodySchema = z.object({
            ticketID: z.number().int().positive(),
            feedback: z.object({
                age: z.enum(['<12', '12-14', '15-18', '19-25', '>25']).optional(),
                feeling: z.enum(['Oui vraiment', 'un peu', 'moyennement', 'pas vraiment', 'pas du tout']).optional(),
                gender: z.enum(['Homme', 'Femme', 'Autre']).optional(),
                previouslyOpened: yesNo.optional(),
                previouslyAtTrefle: yesNo.optional(),
                location: z.enum(['France', 'Autre pays Francophone', 'Autre']).optional(),
                region: z.string().max(64).optional(),
            }).strict(),
        });

        try {
            const {ticketID, feedback} = bodySchema.parse((req.body ?? {}) as any);

            // Either the visitor who owns the ticket (signed widget cookies), or staff with access
            // to it. Nobody is looked up before one of the two is shown.
            const session = verifyWidgetSession(req.cookies ?? {});
            let userId = session ? null : await deps.authenticate(req);
            if (!session && !userId) return reply.status(401).send('unauthorized');

            const ticket = await deps.findTicketById(ticketID);
            const isVisitor = !!session && !!ticket?.channelId && session.channelId === ticket.channelId;
            if (!isVisitor) {
                userId ??= await deps.authenticate(req);
                if (!userId) return reply.status(401).send('unauthorized');
                if (!(await mayAct(await deps.getPermissions(userId), ticket?.assignedUserId, userId))) return reply.status(403).send('forbidden');
            }
            if (!ticket) return reply.status(404).send({success: false, error: 'No ticket found'});
            // The form is offered once the écoute has ended (#266)
            if (ticket.statusName !== 'closed' && ticket.statusName !== 'commented') {
                return reply.status(409).send({success: false, error: 'ticket_open'});
            }

            await deps.updateTicket(ticketID, {feedback});
            // The ticket is not echoed back: it holds staff notes the visitor must not see.
            return reply.send({success: true});
        } catch (e) {
            if (e instanceof z.ZodError) return reply.status(400).send({success: false, error: e.flatten()});
            req.log.error(e);
            return reply.status(500).send({success: false, error: 'internal_error'});
        }
    });
}

