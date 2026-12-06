import type {FastifyInstance} from 'fastify';
import {prisma} from '../../prisma.js';
import {authenticate} from '../../auth.js';
import {getUserPermissions, hasPermission} from '../../lib/permissions.js';
import {parseWeeklyCap, planningMonth, WEEKLY_CAP_KEY} from '../../lib/planningRules.js';
import {type Shift, teamLoad} from '../../lib/teamLoad.js';

export interface TeamLoadDeps {
    authenticate: (req: any) => Promise<string | null | undefined>;
    permissionsOf: (userId: string) => Promise<string[]>;
    /** Confirmed registrations on permanences not cancelled, starting in [from, to) */
    shifts: (from: Date, to: Date) => Promise<Shift[]>;
    weeklyCap: () => Promise<number>;
}

const defaultDeps: TeamLoadDeps = {
    authenticate,
    permissionsOf: getUserPermissions,
    shifts: async (from, to) => (await prisma.eventRegistration.findMany({
        where: {status: 'confirmed', roleSlot: {event: {cancelledAt: null, start: {gte: from, lt: to}}}},
        select: {userId: true, roleSlot: {select: {event: {select: {id: true, start: true}}}}},
    })).map(r => ({userId: r.userId, eventId: r.roleSlot.event.id, start: r.roleSlot.event.start})),
    weeklyCap: async () => parseWeeklyCap((await prisma.settings.findUnique({where: {key: WEEKLY_CAP_KEY}}))?.value),
};

/**
 * GET /v1/admin/team-load: the team's load in figures (lib/teamLoad.ts), for those holding
 * management.view_team_load. Counts only: no name, no id, no ranking.
 */
export async function registerTeamLoadRoutes(app: FastifyInstance, deps: TeamLoadDeps = defaultDeps) {
    app.get('/v1/admin/team-load', async (req, reply) => {
        const userId = await deps.authenticate(req);
        if (!userId) return reply.status(401).send('unauthorized');
        if (!hasPermission(await deps.permissionsOf(userId), 'management.view_team_load')) {
            return reply.status(403).send({success: false, message: 'Accès refusé : permission management.view_team_load requise'});
        }
        const now = new Date();
        // Six months back (the trend) to the end of this month
        const from = planningMonth(now, -5).from;
        const to = planningMonth(now).to;
        const [shifts, cap] = await Promise.all([deps.shifts(from, to), deps.weeklyCap()]);
        return reply.send({success: true, load: teamLoad(shifts, now, cap)});
    });
}
