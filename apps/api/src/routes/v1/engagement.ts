import type {FastifyInstance} from 'fastify';
import {z} from 'zod';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getActor, hasPermission} from '../../lib/permissions.js';
import {parseStatsRange} from '../../lib/statsRange.js';
import {engagementSeries, engagementSnapshot, periodsOf} from '../../lib/engagement.js';
import {isBotAccount} from '../../lib/accountStanding.js';

/**
 * The volunteers' engagement over time (lib/engagement.ts), for those who may see the statistics:
 * counts and rates only, never a person. And the dates marked on it (a recruitment campaign, a
 * new training…), to see whether the curves move after a lever was tried.
 */

/** Closed accounts are kept, emptied, under this address (apps/web/app/actions/users.ts) */
const CLOSED_EMAIL_SUFFIX = '@compte-supprime.invalid';

async function requireStats(req: any, reply: any) {
    const userId = await authenticate(req);
    const actor = userId ? await getActor(userId) : null;
    if (!actor) {
        reply.status(401).send('unauthorized');
        return null;
    }
    if (!hasPermission(actor.permissions, 'management.view_stats')) {
        reply.status(403).send('forbidden: management.view_stats required');
        return null;
    }
    return {userId: userId!};
}

const markerSchema = z.object({
    date: z.string().datetime({offset: true}),
    label: z.string().trim().min(1).max(120),
}).strict();

export async function registerEngagementRoutes(app: FastifyInstance) {
    // GET /v1/admin/stats/engagement?start&end&interval: the series, the totals, today's snapshot, the markers
    app.get('/v1/admin/stats/engagement', async (req, reply) => {
        if (!await requireStats(req, reply)) return;
        const range = parseStatsRange(req.query as {start?: string; end?: string; interval?: string});
        if ('error' in range) return reply.status(400).send({success: false, error: range.error});
        const {startDate, endDate, interval} = range;
        const within = {gte: startDate, lte: endDate};
        const now = new Date();

        const [tickets, presences, slots, withdrawals, created, closed, calls, markers] = await Promise.all([
            prisma.ticket.findMany({where: {createdAt: within, assignedUserId: {not: null}}, select: {createdAt: true, assignedUserId: true}}),
            prisma.permanencePresence.findMany({where: {joinedAt: within}, select: {userId: true, eventId: true, joinedAt: true, leftAt: true}}),
            prisma.roleSlot.findMany({
                where: {event: {start: within}},
                select: {goalCount: true, event: {select: {start: true}}, _count: {select: {registrations: {where: {status: 'confirmed'}}}}},
            }),
            prisma.eventRegistration.findMany({where: {withdrawalRequestedAt: within}, select: {withdrawalRequestedAt: true}}),
            prisma.user.findMany({where: {createdAt: within}, select: {id: true, createdAt: true}}),
            prisma.user.findMany({where: {email: {endsWith: CLOSED_EMAIL_SUFFIX}, updatedAt: within}, select: {updatedAt: true}}),
            prisma.pushSentOnce.findMany({where: {key: {startsWith: 'reinforcement:'}, sentAt: within}, select: {key: true, sentAt: true}}),
            prisma.engagementMarker.findMany({where: {date: within}, orderBy: {date: 'asc'}, select: {id: true, date: true, label: true}}),
        ]);

        const periods = periodsOf(startDate, endDate, interval);
        const {points, summary} = engagementSeries({
            tickets,
            presences,
            slots: slots.map(s => ({eventStart: s.event.start, goal: s.goalCount, filled: s._count.registrations})),
            withdrawals: withdrawals.map(w => w.withdrawalRequestedAt!),
            accountsCreated: created.filter(u => !isBotAccount(u.id)).map(u => u.createdAt),
            accountsClosed: closed.map(u => u.updatedAt),
            // "reinforcement:<event>:<time>" (lib/push.ts, callReinforcement)
            reinforcementCalls: calls.map(c => ({eventId: c.key.split(':')[1], at: c.sentAt})),
        }, periods, now);

        // Today: the accounts with access, and when each was last active (all time)
        const [accounts, lastEcoutes, lastPresences] = await Promise.all([
            prisma.user.findMany({
                where: {NOT: [{email: {endsWith: CLOSED_EMAIL_SUFFIX}}, {banned: true}, {role: 'none'}, {role: ''}, {role: null}]},
                select: {id: true, createdAt: true, lastLoginAt: true},
            }),
            prisma.ticket.groupBy({by: ['assignedUserId'], where: {assignedUserId: {not: null}}, _max: {createdAt: true}}),
            prisma.permanencePresence.groupBy({by: ['userId'], _max: {joinedAt: true}}),
        ]);
        const snapshot = engagementSnapshot({
            accounts: accounts.filter(a => !isBotAccount(a.id)),
            lastEcoute: new Map(lastEcoutes.filter(r => r.assignedUserId && r._max.createdAt).map(r => [r.assignedUserId!, r._max.createdAt!])),
            lastPresence: new Map(lastPresences.filter(r => r._max.joinedAt).map(r => [r.userId, r._max.joinedAt!])),
        }, now);

        return reply.send({success: true, points, summary, snapshot, markers});
    });

    // POST /v1/admin/stats/markers: a date to mark on the curves ("Campagne de recrutement")
    app.post('/v1/admin/stats/markers', async (req, reply) => {
        const actor = await requireStats(req, reply);
        if (!actor) return;
        const parsed = markerSchema.safeParse(req.body ?? {});
        if (!parsed.success) return reply.status(400).send({success: false, error: 'invalid_marker'});
        const marker = await prisma.engagementMarker.create({
            data: {date: new Date(parsed.data.date), label: parsed.data.label, createdById: actor.userId},
            select: {id: true, date: true, label: true},
        });
        return reply.send({success: true, marker});
    });

    app.delete('/v1/admin/stats/markers/:id', async (req, reply) => {
        if (!await requireStats(req, reply)) return;
        const {id} = req.params as {id: string};
        const removed = await prisma.engagementMarker.deleteMany({where: {id}});
        if (!removed.count) return reply.status(404).send({success: false, error: 'not_found'});
        return reply.send({success: true});
    });
}
