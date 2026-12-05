import prisma from "@/lib/prisma";
import {can, type Access} from "@/lib/userPermissions";
import {mentionCounts} from "@/lib/mention-store";
import {DIRECT_PREFIX} from "@/lib/direct-channel";
import {MENTION_RE} from "@/lib/mentions";
import {channelMentionsToText} from "@/lib/channel-mentions";
import {parisRegistrationDeadline, roleLabel, slotHours} from "@/lib/planning";

/**
 * What a volunteer sees first when they open Solar (app/app/page.tsx): the permanence going on, what
 * waits for them, their next permanences, and where help is needed. Read on the server, for the
 * signed-in member only. Never callable from a browser.
 */

/** A permanence can be joined this long before it starts (same as the API's JOIN_EARLY_MINUTES). */
const JOIN_EARLY_MINUTES = 30;
/** How far ahead the next permanences and the open slots are looked for. */
const AHEAD_DAYS = 21;
/** A closed écoute still asks for its transmission this long (same as the API's reminders). */
const TRANSMISSION_WINDOW_MS = 3 * 24 * 60 * 60 * 1000;

/**
 * The permanences a volunteer may still be asked to join (the "on a besoin de vous" list). A cancelled
 * one (#329) is left out.
 */
const OPEN_FOR_VOLUNTEERS = {cancelledAt: null} as const;

export type HomePermanence = {
    id: string;
    title: string;
    start: Date;
    end: Date;
    /** Registered on it, and there (joined) */
    registered: boolean;
    present: boolean;
    /** Volunteers there now */
    presentCount: number;
};

export type HomeTodo =
    | {kind: "ecoute"; channelId: string; reference: string; since: Date; voice: boolean}
    | {kind: "transmission"; channelId: string; reference: string}
    | {kind: "mentions"; channelId: string; label: string; href: string; count: number}
    | {kind: "direct"; channelId: string; label: string; href: string}
    | {kind: "pending"; eventId: string; title: string; start: Date; withdrawal: boolean};

export type HomeShift = {
    eventId: string;
    /** The slot and the registration on it, for the actions (leave, cancel a request) */
    slotId: string;
    registrationId: string;
    title: string;
    start: Date;
    end: Date;
    role: string;
    /** "pending": asked after the deadline, waiting for a manager; withdrawal: asked to leave */
    status: "confirmed" | "pending";
    withdrawal: boolean;
    /** Past Monday 12:00 of its week: leaving is a request a manager answers */
    afterDeadline: boolean;
};

export type HomeNeed = {
    eventId: string;
    title: string;
    start: Date;
    end: Date;
    /**
     * Slots of the member's own roles still below their target (a target, not a limit), with how many
     * are missing; `hours` for a slot covering only part of the permanence (two of the same role apart)
     */
    slots: {slotId: string; role: string; left: number; goal: number; hours: {from: Date; to: Date} | null}[];
    /** Past Monday 12:00 of its week: joining is a request a manager answers */
    afterDeadline: boolean;
};

/** A permanence of the coming days, with how full it is */
export type HomeWeekEvent = {
    id: string;
    title: string;
    start: Date;
    end: Date;
    filled: number;
    goal: number;
    mine: boolean;
};

export type HomeMessage = {
    id: number;
    author: string;
    image: string | null;
    at: Date;
    text: string;
};

export type HomeData = {
    name: string;
    now: Date;
    /** Writes in écoutes and may join permanences */
    handlesEcoutes: boolean;
    /** Assigns écoutes, sees the live dashboard */
    manages: boolean;
    managesAccounts: boolean;
    /** May register on, and leave, their own slots (the home's buttons) */
    canRegister: boolean;
    canUnregister: boolean;
    permanence: HomePermanence | null;
    /** Écoutes waiting for a volunteer (for those who handle them) */
    waiting: number;
    todos: HomeTodo[];
    shifts: HomeShift[];
    needs: HomeNeed[];
    /** The next 7 days of permanences, today first */
    week: HomeWeekEvent[];
    /** Who is at the permanence going on */
    team: {id: string; name: string; image: string | null}[];
    /** The latest messages of Discussion BE libre */
    latest: HomeMessage[];
    /** Their own figures: écoutes in the last 30 days, permanences joined in the last 90 */
    engagement: {ecoutes30: number; permanences90: number};
};

const reference = (id: number) => String(id).padStart(5, "0");

/** The channel a mention or a message is in, as the sidebar names it. */
function channelLabel(channelId: string, permanenceChannels: Set<string>): {label: string; href: string} | null {
    if (channelId === "1") return {label: "Discussion BE libre", href: "/app/be"};
    if (channelId === "benevoles") return {label: "Chat bénévoles", href: "/app/benevoles"};
    if (permanenceChannels.has(channelId)) return {label: "Chat permanence", href: "/app/chat"};
    return null;
}

export async function loadHome(access: Access): Promise<HomeData> {
    const now = new Date();
    const userId = access.userId;
    const handlesEcoutes = can(access.permissions, "tickets.send_message");
    const manages = can(access.permissions, "tickets.attribute");

    const [user, current, myRegistrations, myEcoutes, closed, waiting, reads, upcoming] = await Promise.all([
        prisma.user.findUnique({where: {id: userId}, select: {name: true, displayUsername: true}}),
        // The permanence going on (or about to start), as the API picks it
        prisma.event.findMany({
            where: {end: {gt: now}, start: {lte: new Date(now.getTime() + JOIN_EARLY_MINUTES * 60_000)}, cancelledAt: null},
            select: {id: true, title: true, start: true, end: true, channelID: true},
            orderBy: {start: "asc"},
        }),
        // Their registrations from now on (by slot: some older ones have no event of their own)
        prisma.eventRegistration.findMany({
            where: {userId, roleSlot: {event: {end: {gt: now}, start: {lte: new Date(now.getTime() + AHEAD_DAYS * 86_400_000)}, cancelledAt: null}}},
            select: {
                id: true, status: true, withdrawalRequestedAt: true,
                roleSlot: {select: {id: true, role: true, startsAt: true, endsAt: true, event: {select: {id: true, title: true, start: true, end: true}}}},
            },
        }),
        prisma.ticket.findMany({
            where: {assignedUserId: userId, statusName: "started", channelId: {not: null}},
            select: {id: true, channelId: true, createdAt: true, voice: true},
            orderBy: {createdAt: "asc"},
        }),
        // Ended without their transmission
        prisma.ticket.findMany({
            where: {assignedUserId: userId, statusName: "closed", channelId: {not: null}, updatedAt: {gte: new Date(now.getTime() - TRANSMISSION_WINDOW_MS)}},
            select: {id: true, channelId: true},
            orderBy: {updatedAt: "asc"},
        }),
        handlesEcoutes ? prisma.ticket.count({where: {statusName: "waiting"}}) : Promise.resolve(0),
        prisma.userChannelRead.findMany({where: {userId}, select: {channelId: true, lastRead: true}}),
        // Upcoming permanences with their slots, for the open places
        prisma.event.findMany({
            where: {...OPEN_FOR_VOLUNTEERS, start: {gt: now, lte: new Date(now.getTime() + AHEAD_DAYS * 86_400_000)}},
            select: {
                id: true, title: true, start: true, end: true,
                roleSlots: {select: {id: true, role: true, goalCount: true, part: true, startsAt: true, endsAt: true, registrations: {where: {status: "confirmed"}, select: {userId: true}}}},
            },
            orderBy: {start: "asc"},
        }),
    ]);

    // ---- The permanence going on: running first, else the one starting soon
    const t = now.getTime();
    const running = current.filter(e => e.start.getTime() <= t).sort((a, b) => b.end.getTime() - a.end.getTime())[0] ?? current[0] ?? null;
    let permanence: HomePermanence | null = null;
    let team: HomeData["team"] = [];
    if (running) {
        const [presences, registered] = await Promise.all([
            prisma.permanencePresence.findMany({
                where: {eventId: running.id, leftAt: null},
                select: {userId: true, user: {select: {name: true, displayUsername: true, image: true}}},
                orderBy: {joinedAt: "asc"},
            }),
            prisma.eventRegistration.count({where: {userId, status: "confirmed", roleSlot: {eventId: running.id}}}),
        ]);
        const seen = new Set<string>();
        team = presences.filter(p => !seen.has(p.userId) && !!seen.add(p.userId))
            .map(p => ({id: p.userId, name: p.user.displayUsername || p.user.name, image: p.user.image}));
        permanence = {
            id: running.id, title: running.title, start: running.start, end: running.end,
            registered: registered > 0,
            present: presences.some(p => p.userId === userId),
            presentCount: new Set(presences.map(p => p.userId)).size,
        };
    }

    // ---- Their next permanences (one line per permanence, the first slot's role)
    const shiftsById = new Map<string, HomeShift>();
    for (const r of myRegistrations) {
        const e = r.roleSlot.event;
        if (permanence && e.id === permanence.id) continue;
        if (shiftsById.has(e.id)) continue;
        shiftsById.set(e.id, {
            eventId: e.id, title: e.title,
            slotId: r.roleSlot.id, registrationId: r.id,
            start: r.roleSlot.startsAt ?? e.start, end: r.roleSlot.endsAt ?? e.end,
            role: roleLabel(r.roleSlot.role),
            status: r.status === "pending" ? "pending" : "confirmed",
            withdrawal: !!r.withdrawalRequestedAt,
            afterDeadline: now > parisRegistrationDeadline(e.start),
        });
    }
    const shifts = [...shiftsById.values()].sort((a, b) => a.start.getTime() - b.start.getTime());

    // ---- Where help is needed: slots of their own roles below their target, where they are not yet
    const mine = new Set(myRegistrations.map(r => r.roleSlot.event.id));
    const roles = new Set(access.roles);
    const needs: HomeNeed[] = upcoming
        .filter(e => !mine.has(e.id))
        .map(e => ({
            eventId: e.id, title: e.title, start: e.start, end: e.end,
            slots: e.roleSlots
                .filter(s => roles.has(s.role) && s.registrations.length < s.goalCount)
                .map(s => {
                    const {from, to} = slotHours({
                        part: s.part === "first" || s.part === "second" ? s.part : null,
                        startsAt: s.startsAt?.toISOString() ?? null,
                        endsAt: s.endsAt?.toISOString() ?? null,
                    }, e.start, e.end);
                    const whole = from.getTime() === e.start.getTime() && to.getTime() === e.end.getTime();
                    return {slotId: s.id, role: roleLabel(s.role), left: s.goalCount - s.registrations.length, goal: s.goalCount, hours: whole ? null : {from, to}};
                }),
            afterDeadline: now > parisRegistrationDeadline(e.start),
        }))
        .filter(e => e.slots.length > 0)
        .slice(0, 4);

    // ---- What waits for them
    const todos: HomeTodo[] = [];
    for (const tk of myEcoutes) {
        todos.push({kind: "ecoute", channelId: tk.channelId!, reference: reference(tk.id), since: tk.createdAt, voice: tk.voice});
    }
    for (const tk of closed) todos.push({kind: "transmission", channelId: tk.channelId!, reference: reference(tk.id)});

    // Mentions not read yet, by place; private messages not read yet, by person
    const lastRead = new Map(reads.map(r => [r.channelId, r.lastRead]));
    const permanenceChannels = new Set((await prisma.event.findMany({
        where: {end: {gte: new Date(t - 7 * 86_400_000)}, start: {lte: now}},
        select: {channelID: true},
    })).map(e => e.channelID));
    const mentions = await mentionCounts(userId, lastRead);
    const mentionsByPlace = new Map<string, {label: string; href: string; count: number; channelId: string}>();
    for (const [channelId, count] of Object.entries(mentions)) {
        if (!count || channelId.startsWith(DIRECT_PREFIX)) continue;
        const place = channelLabel(channelId, permanenceChannels);
        if (!place) continue;
        const entry = mentionsByPlace.get(place.href) ?? {...place, count: 0, channelId};
        entry.count += count;
        mentionsByPlace.set(place.href, entry);
    }
    for (const m of mentionsByPlace.values()) todos.push({kind: "mentions", ...m});

    const directs = await prisma.directConversation.findMany({
        where: {OR: [{userAId: userId}, {userBId: userId}]},
        select: {
            channelId: true, userAId: true, userBId: true,
            channel: {select: {messages: {orderBy: {createdAt: "desc"}, take: 1, select: {createdAt: true, userId: true}}}},
        },
    });
    const unreadDirects = directs.filter(d => {
        const last = d.channel.messages[0];
        if (!last || last.userId === userId) return false;
        const read = lastRead.get(d.channelId);
        return !read || last.createdAt > read;
    });
    const others = await prisma.user.findMany({
        where: {id: {in: unreadDirects.map(d => (d.userAId === userId ? d.userBId : d.userAId))}},
        select: {id: true, name: true, displayUsername: true},
    });
    const nameOf = new Map(others.map(o => [o.id, o.displayUsername || o.name]));
    for (const d of unreadDirects) {
        const otherId = d.userAId === userId ? d.userBId : d.userAId;
        todos.push({kind: "direct", channelId: d.channelId, label: nameOf.get(otherId) ?? "Un membre", href: `/app/messages/${d.channelId}`});
    }

    for (const s of shifts) {
        if (s.status === "pending" || s.withdrawal) {
            todos.push({kind: "pending", eventId: s.eventId, title: s.title, start: s.start, withdrawal: s.withdrawal});
        }
    }

    // ---- The coming week: today (from midnight, Paris) and the 6 days after
    const parisNow = new Date(now.toLocaleString("en-US", {timeZone: "Europe/Paris"}));
    const midnight = new Date(now.getTime() - (parisNow.getHours() * 3600 + parisNow.getMinutes() * 60 + parisNow.getSeconds()) * 1000 - now.getMilliseconds());
    const weekEvents = await prisma.event.findMany({
        where: {end: {gt: midnight}, start: {lt: new Date(midnight.getTime() + 7 * 86_400_000)}, cancelledAt: null},
        select: {
            id: true, title: true, start: true, end: true,
            roleSlots: {select: {goalCount: true, registrations: {where: {status: "confirmed"}, select: {userId: true}}}},
        },
        orderBy: {start: "asc"},
    });
    const week: HomeWeekEvent[] = weekEvents.map(e => ({
        id: e.id, title: e.title, start: e.start, end: e.end,
        filled: e.roleSlots.reduce((n, s) => n + s.registrations.length, 0),
        goal: e.roleSlots.reduce((n, s) => n + s.goalCount, 0),
        mine: e.roleSlots.some(s => s.registrations.some(r => r.userId === userId)),
    }));

    // ---- The latest of Discussion BE libre (open to every member), mentions shown as names
    const raw = await prisma.message.findMany({
        where: {channelId: "1", internal: false},
        orderBy: {createdAt: "desc"},
        take: 5,
        select: {id: true, createdAt: true, userId: true, content: true, externalAuthor: true},
    });
    const texts = raw.map(m => Buffer.from(m.content).toString("utf8"));
    const ids = new Set<string>(raw.flatMap(m => (m.userId ? [m.userId] : [])));
    for (const text of texts) for (const m of text.matchAll(MENTION_RE)) ids.add(m[1]);
    const people = new Map((await prisma.user.findMany({
        where: {id: {in: [...ids]}},
        select: {id: true, name: true, displayUsername: true, image: true},
    })).map(u => [u.id, u]));
    const latest: HomeMessage[] = raw.map((m, i) => {
        const author = m.userId ? people.get(m.userId) : null;
        const external = !author ? (m.externalAuthor as {name?: string; avatarUrl?: string | null} | null) : null;
        const text = channelMentionsToText(texts[i].replace(MENTION_RE, (_, id: string) => {
            const u = people.get(id);
            return `@${u?.displayUsername || u?.name || "membre"}`;
        })).trim();
        return {
            id: m.id, at: m.createdAt,
            author: author?.displayUsername || author?.name || external?.name || "Membre",
            image: author?.image ?? external?.avatarUrl ?? null,
            // A GIF or a picture alone: said, not shown as an address
            text: /^https?:\/\/\S+$/.test(text) ? "a partagé un lien ou un GIF" : text,
        };
    }).reverse();

    // ---- Their own figures
    const [ecoutes30, permanences90] = await Promise.all([
        prisma.ticket.count({where: {assignedUserId: userId, createdAt: {gte: new Date(t - 30 * 86_400_000)}}}),
        prisma.permanencePresence.findMany({
            where: {userId, joinedAt: {gte: new Date(t - 90 * 86_400_000)}},
            select: {eventId: true},
            distinct: ["eventId"],
        }).then(rows => rows.length),
    ]);

    return {
        name: user?.displayUsername || user?.name?.split(" ")[0] || "",
        now,
        handlesEcoutes,
        manages,
        managesAccounts: access.managesAccounts,
        canRegister: can(access.permissions, "permanence.register"),
        canUnregister: can(access.permissions, "permanence.unregister"),
        permanence,
        waiting,
        todos,
        shifts: shifts.slice(0, 5),
        needs,
        week,
        team,
        latest,
        engagement: {ecoutes30, permanences90},
    };
}
