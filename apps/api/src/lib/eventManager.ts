import {Prisma, prisma} from '../prisma.js';
import {createChannel} from './channelsManager.js';
import {format} from 'date-fns';
import {EventInput} from './types.js';
import {hasPermission} from './permissions.js';
import {splitRoles} from './roleAssignment.js';
import {notifyPlanningChange, registeredOn} from './planningNotices.js';
import {
    canActOnOthers,
    planSlotChanges,
    registrationDeadline,
    resolveSlotHours,
    selfLeaveOutcome,
    type PlanningActor,
    type SlotEdit,
    capOutcome,
    parseWeeklyCap,
    planningWeek,
    WEEKLY_CAP_KEY,
} from './planningRules.js';

const channelName = (title: string, start: Date) => `${title} du ${format(start, "dd/MM/yyyy")}`;

/** Each slot's hours, checked against the permanence's: throws the first slot that does not fit. */
function slotHours(start: Date, end: Date, slots: {role: string; part?: 'first' | 'second' | null; startsAt?: Date | null; endsAt?: Date | null}[]) {
    return slots.map(slot => {
        const hours = resolveSlotHours({start, end}, slot, `Le créneau « ${slot.role} »`);
        if ('error' in hours) throw new Error(hours.error);
        return hours;
    });
}

export async function saveEvent(eventData: EventInput) {
    const {title, description, start, end, userId, roleSlots} = eventData;
    const hours = slotHours(new Date(start), new Date(end), roleSlots);

    const channel = await createChannel(channelName(title, new Date(start)));

    const event = await prisma.event.create({
        data: {
            title,
            description,
            start: new Date(start),
            end: new Date(end),
            userId,
            roleSlots: {
                create: roleSlots.map((slot, i) => ({
                    role: slot.role,
                    goalCount: slot.goalCount,
                    ...hours[i],
                })),
            },
            channelID: channel.id,
        },
        include: {
            roleSlots: true,
        },
    });

    return event;
}

export type EventUpdate = {
    title?: string;
    description?: string;
    start?: Date;
    end?: Date;
    roleSlots?: SlotEdit[];
};

/** Edits the times and slots of an event. Removed slots take their registrations with them. */
export async function updateEvent(eventId: string, changes: EventUpdate) {
    return prisma.$transaction(async (tx) => {
        const event = await tx.event.findUnique({
            where: {id: eventId},
            include: {roleSlots: {include: {_count: {select: {registrations: true}}}}},
        });
        if (!event) throw new Error("Permanence introuvable.");

        const start = changes.start ?? event.start;
        const end = changes.end ?? event.end;
        if (start >= end) throw new Error("Le début de la permanence doit précéder sa fin.");

        if (changes.roleSlots) {
            const plan = planSlotChanges(
                event.roleSlots.map(s => ({id: s.id, role: s.role, part: s.part, registrations: s._count.registrations})),
                changes.roleSlots,
            );
            if ('error' in plan) throw new Error(plan.error);
            const updateHours = slotHours(start, end, plan.update);
            const createHours = slotHours(start, end, plan.create);
            if (plan.remove.length) await tx.roleSlot.deleteMany({where: {id: {in: plan.remove}, eventId}});
            for (const [i, slot] of plan.update.entries()) {
                await tx.roleSlot.update({
                    where: {id: slot.id},
                    data: {role: slot.role, goalCount: slot.goalCount, ...updateHours[i]},
                });
            }
            if (plan.create.length) {
                await tx.roleSlot.createMany({
                    data: plan.create.map((s, i) => ({eventId, role: s.role, goalCount: s.goalCount, ...createHours[i]})),
                });
            }
        } else {
            // New times only: the slots keep their hours, which must still fit
            slotHours(start, end, event.roleSlots.map(s => ({role: s.role, startsAt: s.startsAt, endsAt: s.endsAt})));
        }

        const title = changes.title ?? event.title;
        const updated = await tx.event.update({
            where: {id: eventId},
            data: {title, description: changes.description, start, end},
            include: {roleSlots: true},
        });
        if (title !== event.title || start.getTime() !== event.start.getTime()) {
            await tx.channel.update({where: {id: event.channelID}, data: {name: channelName(title, start)}});
        }
        return updated;
    });
}

export async function getEvents() {
    const events = await prisma.event.findMany({
        orderBy: {start: "asc"},
        include: {
            roleSlots: {
                include: {
                    registrations: true,
                },
            },
        },
    });

    return events.map((event) => ({
        ...event,
        registrationDeadline: registrationDeadline(event.start),
        roleSlots: event.roleSlots.map((slot) => ({
            id: slot.id,
            role: slot.role,
            part: slot.part,
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            goalCount: slot.goalCount,
            registrationsCount: slot.registrations.filter(r => r.status === 'confirmed').length,
            pendingCount: slot.registrations.filter(r => r.status === 'pending').length,
            withdrawalCount: slot.registrations.filter(r => r.withdrawalRequestedAt).length,
        })),
    }));
}

const registrationUser = {
    select: {
        id: true,
        name: true,
        image: true,
        role: true,
        // Busy = an écoute in progress, as the assignment rule counts it (tickets.ts): archived
        // ("commented") écoutes made everyone who ever listened look busy for good
        tickets: {
            where: {statusName: 'started'},
            select: {id: true},
        },
    },
} as const;

const detailedInclude = {
    roleSlots: {
        include: {
            registrations: {include: {user: registrationUser}, orderBy: {registeredAt: 'asc'}},
        },
    },
} as const satisfies Prisma.EventInclude;

type DetailedEvent = Prisma.EventGetPayload<{include: typeof detailedInclude}>;

/** An event with its slots and who is on each: names, requests, withdrawals. */
function detailed(event: DetailedEvent) {
    return {
        ...event,
        registrationDeadline: registrationDeadline(event.start),
        roleSlots: event.roleSlots.map((slot) => ({
            id: slot.id,
            role: slot.role,
            part: slot.part,
            startsAt: slot.startsAt,
            endsAt: slot.endsAt,
            goalCount: slot.goalCount,
            registrationsCount: slot.registrations.filter(r => r.status === 'confirmed').length,
            pendingCount: slot.registrations.filter(r => r.status === 'pending').length,
            withdrawalCount: slot.registrations.filter(r => r.withdrawalRequestedAt).length,
            registrations: slot.registrations.map(({user: {tickets, ...user}, withdrawalRequestedAt, ...r}) => ({
                ...r,
                withdrawalRequested: !!withdrawalRequestedAt,
                user: {...user, hasActiveTicket: tickets.length > 0},
            })),
        })),
    };
}

async function findEventWhere(where: Prisma.EventWhereInput) {
    const event = await prisma.event.findFirst({where, include: detailedInclude});
    return event ? detailed(event) : null;
}

/** The permanences starting in [from, to), with their people: one request for a week of the planning. */
export async function getEventsBetween(from: Date, to: Date) {
    const events = await prisma.event.findMany({
        where: {start: {gte: from, lt: to}},
        orderBy: {start: 'asc'},
        include: detailedInclude,
    });
    return events.map(detailed);
}

export const findEvent = (eventId: string) => findEventWhere({id: eventId});
export const findEventByChannel = (channelId: string) => findEventWhere({channelID: channelId});

type SlotTarget = {eventId: string; part?: 'first' | 'second'; roleSlotId?: string};

/** The slot a registration request is about: the one given, or the first of the person's roles. */
async function resolveSlot({eventId, part, roleSlotId}: SlotTarget, roles: string[], preferFree: boolean) {
    if (roleSlotId) {
        const slot = await prisma.roleSlot.findUnique({where: {id: roleSlotId}, include: {registrations: true}});
        if (!slot || slot.eventId !== eventId) throw new Error("Créneau sélectionné introuvable dans cette permanence.");
        // Split slots (first/second part) must match the requested part, whatever the role is called
        if (slot.part && part && slot.part !== part) throw new Error("Sélection de partie invalide pour ce créneau.");
        return slot;
    }
    const slots = await prisma.roleSlot.findMany({
        where: {
            eventId,
            role: {in: roles},
            // A requested part picks among split slots; slots that are not split stay eligible
            ...(part ? {OR: [{part}, {part: null}]} : {}),
        },
        include: {registrations: true},
    });
    if (!slots.length) {
        throw new Error(`Aucun créneau disponible pour ces rôles${part ? ` et cette partie` : ''} dans cette permanence.`);
    }
    if (!preferFree) return slots[0];
    return slots.find(s => s.registrations.filter(r => r.status === 'confirmed').length < s.goalCount) ?? slots[0];
}

async function findTarget(userId: string) {
    const user = await prisma.user.findUnique({where: {id: userId}, select: {id: true, role: true, banned: true}});
    // The id exactly as stored: MySQL also finds it from a case or trailing-space variant, which
    // would not be recognised as the actor's own (and pass for someone else's)
    if (!user || user.banned || user.id !== userId) throw new Error("Utilisateur introuvable.");
    return {...user, roles: splitRoles(user.role)};
}

/**
 * Registers `targetUserId` on a slot. Yourself: needs permanence.register; after the deadline it
 * is a request a manager approves. Someone else: needs register_other_user on a peer slot or
 * register_other_all, and is confirmed straight away. A slot's number is a target, not a limit:
 * below it the permanence may be cancelled, above it everyone is welcome, so nobody is turned away
 * once it is reached. The check and the insert run in one transaction holding the slot row, so the
 * same person cannot be registered twice at once.
 */
/**
 * Registering someone beyond the weekly cap: the person acting is asked to confirm (409 with
 * `over_cap`), then sends the request again with `confirmOverCap`.
 */
export class OverCapConfirmation extends Error {
    constructor(public readonly cap: number, public readonly count: number) {
        super('over_cap');
    }
}

/** The weekly cap (0: none) and how many other permanences `userId` is signed up for that week. */
export async function weeklyLoad(userId: string, eventId: string, eventStart: Date, db: Pick<typeof prisma, 'settings' | 'event'> = prisma): Promise<{cap: number; count: number}> {
    const cap = parseWeeklyCap((await db.settings.findUnique({where: {key: WEEKLY_CAP_KEY}}))?.value);
    if (!cap) return {cap, count: 0};
    const {from, to} = planningWeek(eventStart);
    const events = await db.event.findMany({
        where: {
            id: {not: eventId}, cancelledAt: null, start: {gte: from, lt: to},
            roleSlots: {some: {registrations: {some: {userId}}}},
        },
        select: {id: true},
    });
    return {cap, count: events.length};
}

export async function registerUserToEvent(
    target: SlotTarget & {targetUserId: string; confirmOverCap?: boolean},
    actor: PlanningActor,
) {
    const self = target.targetUserId === actor.id;
    if (self && !hasPermission(actor.permissions, 'permanence.register')) {
        throw new Error("Vous n'avez pas la permission de vous inscrire au planning.");
    }
    const event = await prisma.event.findUnique({where: {id: target.eventId}, select: {start: true, cancelledAt: true}});
    if (!event) throw new Error("Permanence introuvable.");
    if (event.cancelledAt) throw new Error("Cette permanence est annulée : elle ne prend plus d'inscription.");

    const user = await findTarget(target.targetUserId);
    const slot = await resolveSlot(target, user.roles, true);
    if (!self && !canActOnOthers(actor, slot.role, 'register')) {
        throw new Error("Permissions insuffisantes pour inscrire quelqu'un sur ce créneau.");
    }
    if (!user.roles.includes(slot.role)) {
        throw new Error(self
            ? "Vous n'êtes pas autorisé à vous inscrire à ce créneau."
            : "Cette personne n'a pas le rôle demandé par ce créneau.");
    }

    // Digital well-being: a limit on permanences per week (Configuration › Planning). Checked in
    // the registration's transaction, the person's row locked: registrations sent together are
    // counted one after the other
    const checkWeeklyCap = (load: {cap: number; count: number}) => {
        const outcome = capOutcome({cap: load.cap, alreadyThatWeek: load.count, self, confirmed: !!target.confirmOverCap});
        if (outcome === 'refused') {
            throw new Error(`Vous êtes déjà inscrit·e à ${load.count} permanence${load.count > 1 ? 's' : ''} cette semaine, `
                + `le maximum fixé par l'association (${load.cap}). Prenez soin de vous : l'équipe est là.`);
        }
        if (outcome === 'confirm') throw new OverCapConfirmation(load.cap, load.count);
    };
    checkWeeklyCap(await weeklyLoad(user.id, target.eventId, event.start));

    const afterDeadline = new Date() > registrationDeadline(event.start);
    const status = self && afterDeadline ? 'pending' : 'confirmed';

    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM \`user\` WHERE id = ${user.id} FOR UPDATE`;
        checkWeeklyCap(await weeklyLoad(user.id, target.eventId, event.start, tx));
        await tx.$queryRaw`SELECT id FROM role_slot WHERE id = ${slot.id} FOR UPDATE`;
        const existing = await tx.eventRegistration.findFirst({where: {userId: user.id, roleSlotId: slot.id}});
        if (existing) throw new Error(self ? "Vous êtes déjà inscrit à ce créneau." : "Cette personne est déjà inscrite à ce créneau.");
        return tx.eventRegistration.create({
            data: {userId: user.id, roleSlotId: slot.id, eventId: target.eventId, status},
        });
    });
}

/**
 * Removes the registration of `targetUserId`. Yourself: needs permanence.unregister, and after the
 * deadline only a request still pending can be withdrawn. Someone else, or yourself after the
 * deadline: unregister_other_user on a peer slot or unregister_other_all.
 */
export async function unregisterUserToEvent(target: SlotTarget & {targetUserId: string}, actor: PlanningActor) {
    const self = target.targetUserId === actor.id;
    if (self && !hasPermission(actor.permissions, 'permanence.unregister')) {
        throw new Error("Vous n'avez pas la permission de vous désinscrire du planning.");
    }

    const event = await prisma.event.findUnique({where: {id: target.eventId}, select: {start: true}});
    if (!event) throw new Error("Permanence introuvable.");

    const user = await prisma.user.findUnique({where: {id: target.targetUserId}, select: {id: true, role: true}});
    // Exactly the stored id (see findTarget): a variant of one's own would pass for someone else's
    if (!user || user.id !== target.targetUserId) throw new Error("Utilisateur introuvable.");

    let registration;
    if (target.roleSlotId) {
        const slot = await resolveSlot(target, [], false);
        registration = await prisma.eventRegistration.findFirst({
            where: {userId: user.id, roleSlotId: slot.id},
            include: {roleSlot: true},
        });
    } else {
        registration = await prisma.eventRegistration.findFirst({
            where: {
                userId: user.id,
                roleSlot: {eventId: target.eventId, ...(target.part ? {OR: [{part: target.part}, {part: null}]} : {})},
            },
            include: {roleSlot: true},
        });
    }
    if (!registration) throw new Error("Cette personne n'est pas inscrite à ce créneau.");

    const manages = canActOnOthers(actor, registration.roleSlot.role, 'unregister');
    if (!self && !manages) throw new Error("Permissions insuffisantes pour retirer quelqu'un de ce créneau.");
    if (self) {
        const outcome = selfLeaveOutcome({
            status: registration.status,
            withdrawalRequested: !!registration.withdrawalRequestedAt,
            afterDeadline: new Date() > registrationDeadline(event.start),
        });
        if (typeof outcome === 'object') throw new Error(outcome.error);
        // After the deadline: the volunteer stays on the slot until a manager agrees
        if (outcome === 'request') {
            await prisma.eventRegistration.update({where: {id: registration.id}, data: {withdrawalRequestedAt: new Date()}});
            return {id: registration.id, status: registration.status, withdrawalRequested: true};
        }
    }

    await prisma.eventRegistration.delete({where: {id: registration.id}});
    return {id: registration.id, status: 'removed', withdrawalRequested: false};
}

/**
 * Answers a request to leave a slot made after the deadline. The manager of the slot approves
 * (the registration goes) or refuses (it stays); the volunteer may also take their request back.
 */
export async function answerWithdrawal(registrationId: string, decision: 'approve' | 'refuse' | 'cancel', actor: PlanningActor) {
    const registration = await prisma.eventRegistration.findUnique({
        where: {id: registrationId},
        include: {roleSlot: true},
    });
    if (!registration || !registration.withdrawalRequestedAt) throw new Error("Aucune demande de désinscription en attente.");
    if (decision === 'cancel') {
        if (registration.userId !== actor.id) throw new Error("Seule la personne inscrite peut retirer sa demande.");
    } else if (!canActOnOthers(actor, registration.roleSlot.role, 'unregister')) {
        throw new Error("Permissions insuffisantes pour traiter les demandes de ce créneau.");
    } else if (decision === 'approve' && registration.userId === actor.id && !hasPermission(actor.permissions, 'admin.sudo')) {
        // Someone else must agree: that is what tells the team
        throw new Error("Un·e autre référent·e doit accepter votre désinscription.");
    }
    if (decision === 'approve') {
        await prisma.eventRegistration.delete({where: {id: registrationId}});
    } else {
        await prisma.eventRegistration.update({where: {id: registrationId}, data: {withdrawalRequestedAt: null}});
    }
    return {id: registrationId};
}

export type PlanningRequest = {
    registrationId: string;
    kind: 'join' | 'leave';
    requestedAt: Date;
    user: {id: string; name: string; image: string | null};
    event: {id: string; title: string; start: Date; end: Date};
    slot: {
        id: string;
        role: string;
        part: string | null;
        startsAt: Date | null;
        endsAt: Date | null;
        goalCount: number;
        registrationsCount: number;
    };
};

/**
 * The requests waiting for `actor` on permanences not over yet: registrations after the deadline
 * (slots they may register others on) and withdrawals (slots they may remove people from).
 */
export async function findPlanningRequests(actor: PlanningActor, now = new Date()): Promise<PlanningRequest[]> {
    const rows = await prisma.eventRegistration.findMany({
        where: {
            OR: [{status: 'pending'}, {withdrawalRequestedAt: {not: null}}],
            // A cancelled permanence asks nothing of its managers (#329)
            roleSlot: {event: {end: {gte: now}, cancelledAt: null}},
        },
        include: {
            user: {select: {id: true, name: true, image: true}},
            roleSlot: {
                include: {
                    event: {select: {id: true, title: true, start: true, end: true}},
                    registrations: {where: {status: 'confirmed'}, select: {id: true}},
                },
            },
        },
    });
    return rows
        .map((r): PlanningRequest => ({
            registrationId: r.id,
            kind: r.status === 'pending' ? 'join' : 'leave',
            requestedAt: r.status === 'pending' ? r.registeredAt : r.withdrawalRequestedAt!,
            user: r.user,
            event: r.roleSlot.event,
            slot: {
                id: r.roleSlot.id,
                role: r.roleSlot.role,
                part: r.roleSlot.part,
                startsAt: r.roleSlot.startsAt,
                endsAt: r.roleSlot.endsAt,
                goalCount: r.roleSlot.goalCount,
                registrationsCount: r.roleSlot.registrations.length,
            },
        }))
        .filter(r => canActOnOthers(actor, r.slot.role, r.kind === 'join' ? 'register' : 'unregister'))
        // My own withdrawal is for someone else to answer (admins excepted)
        .filter(r => r.kind === 'join' || r.user.id !== actor.id || hasPermission(actor.permissions, 'admin.sudo'))
        .sort((a, b) => a.event.start.getTime() - b.event.start.getTime() || a.requestedAt.getTime() - b.requestedAt.getTime());
}

/**
 * Approves or refuses a registration request made after the deadline. Only pending requests:
 * a confirmed registration is removed through unregistering, with its own rules. Approving does
 * not depend on the slot's target (a target, not a limit).
 */
export async function updateRegistrationStatus(registrationId: string, status: 'confirmed' | 'rejected', actor: PlanningActor) {
    const registration = await prisma.eventRegistration.findUnique({
        where: {id: registrationId},
        include: {roleSlot: true},
    });
    if (!registration) throw new Error("Inscription introuvable.");
    if (!canActOnOthers(actor, registration.roleSlot.role, 'register')) {
        throw new Error("Permissions insuffisantes pour traiter les demandes de ce créneau.");
    }
    if (registration.status !== 'pending') throw new Error("Cette inscription n'est plus en attente.");
    if (status === 'confirmed'
        && (await prisma.event.findUnique({where: {id: registration.roleSlot.eventId}, select: {cancelledAt: true}}))?.cancelledAt) {
        throw new Error("Cette permanence est annulée : elle ne prend plus d'inscription.");
    }

    if (status === 'rejected') {
        return prisma.eventRegistration.delete({where: {id: registrationId}});
    }

    return prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT id FROM role_slot WHERE id = ${registration.roleSlotId} FOR UPDATE`;
        const result = await tx.eventRegistration.updateMany({
            where: {id: registrationId, status: 'pending'},
            data: {status: 'confirmed'},
        });
        if (result.count === 0) throw new Error("Cette inscription n'est plus en attente.");
        return {id: registrationId, status: 'confirmed'};
    });
}

/** Members who hold the slot's role and are not on it yet, for registering someone else. */
export async function findSlotCandidates(eventId: string, roleSlotId: string, actor: PlanningActor) {
    const slot = await prisma.roleSlot.findUnique({
        where: {id: roleSlotId},
        include: {registrations: {select: {userId: true}}},
    });
    if (!slot || slot.eventId !== eventId) throw new Error("Créneau sélectionné introuvable dans cette permanence.");
    if (!canActOnOthers(actor, slot.role, 'register')) {
        throw new Error("Permissions insuffisantes pour inscrire quelqu'un sur ce créneau.");
    }
    const taken = new Set(slot.registrations.map(r => r.userId));
    const users = await prisma.user.findMany({
        where: {role: {contains: slot.role}, OR: [{banned: null}, {banned: false}]},
        select: {id: true, name: true, role: true},
        orderBy: {name: 'asc'},
    });
    return users
        .filter(u => splitRoles(u.role).includes(slot.role) && !taken.has(u.id))
        .map(u => ({id: u.id, name: u.name}));
}

/** A reason given when cancelling: at most this long. */
export const CANCEL_REASON_MAX = 500;

/**
 * Cancels a permanence without deleting it (#329): it stays on the planning, marked, keeps its
 * registrations (for a restore) but takes no new one, never opens, and leaves the reminders and
 * the permanences to fill. Its volunteers are told, with the reason when there is one.
 */
export async function cancelEvent(eventId: string, reason: string | null, now = new Date()) {
    const event = await prisma.event.findUnique({where: {id: eventId}, select: {end: true, cancelledAt: true}});
    if (!event) return null;
    if (event.cancelledAt) throw new Error("Cette permanence est déjà annulée.");
    if (event.end <= now) throw new Error("Cette permanence est terminée.");
    const cancelReason = reason?.trim().slice(0, CANCEL_REASON_MAX) || null;
    const updated = await prisma.event.update({where: {id: eventId}, data: {cancelledAt: now, cancelReason}});
    notifyPlanningChange('cancelled', await registeredOn([eventId], now), cancelReason);
    return updated;
}

/** Undoes a cancellation: the permanence takes place again, with the registrations it had. */
export async function restoreEvent(eventId: string, now = new Date()) {
    const event = await prisma.event.findUnique({where: {id: eventId}, select: {end: true, cancelledAt: true}});
    if (!event) return null;
    if (!event.cancelledAt) throw new Error("Cette permanence n'est pas annulée.");
    if (event.end <= now) throw new Error("Cette permanence est terminée.");
    const updated = await prisma.event.update({where: {id: eventId}, data: {cancelledAt: null, cancelReason: null}});
    notifyPlanningChange('restored', await registeredOn([eventId], now));
    return updated;
}

/** What deleting a period would remove (#328): its permanences, and how many volunteers are told. */
export type PeriodPreview = {count: number; volunteers: number};

/** The permanences starting in [from, to). */
const inPeriod = (from: Date, to: Date) => ({start: {gte: from, lt: to}});

export async function previewPeriod(from: Date, to: Date, now = new Date()): Promise<PeriodPreview> {
    const ids = (await prisma.event.findMany({where: inPeriod(from, to), select: {id: true}})).map(e => e.id);
    const registered = await registeredOn(ids, now);
    return {count: ids.length, volunteers: new Set(registered.flatMap(e => e.userIds)).size};
}

/**
 * Deletes the permanences starting in [from, to), only when there are still `expected` of them
 * (what the manager confirmed), then tells their volunteers, one notice each. Null when the
 * planning changed since the preview.
 */
export async function deletePeriod(from: Date, to: Date, expected: number, now = new Date()): Promise<{count: number} | null> {
    const ids = (await prisma.event.findMany({where: inPeriod(from, to), select: {id: true}})).map(e => e.id);
    if (ids.length !== expected) return null;
    const registered = await registeredOn(ids, now);
    const {count} = await prisma.event.deleteMany({where: {id: {in: ids}}});
    notifyPlanningChange('deleted', registered);
    return {count};
}

/** Deletes one permanence, telling its volunteers. False when there was none. */
export async function deleteEvent(eventId: string, now = new Date()): Promise<boolean> {
    const registered = await registeredOn([eventId], now);
    const {count} = await prisma.event.deleteMany({where: {id: eventId}});
    if (count) notifyPlanningChange('deleted', registered);
    return count > 0;
}
