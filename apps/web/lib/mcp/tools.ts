import {McpServer} from "@modelcontextprotocol/server";
import {z} from "zod";
import prisma from "@/lib/prisma";
import {can} from "@/lib/userPermissions";
import {PERMISSION_METADATA} from "@/lib/permissions";
import {loadAudienceReport, type AudiencePeriod} from "@/lib/audience/load";
import {summarizeAudience} from "@/lib/audience/summary";
import {mentionedIds, mentionsToText} from "@/lib/mentions";
import {channelMentionsToText} from "@/lib/channel-mentions";
import {callApi, McpApiError} from "./api";
import {hasScope, type McpPrincipal} from "./principal";

/*
 * What an AI client may do in Solar for a member (app/api/mcp): read the planning, the volunteers'
 * chats, the statistics and the site's audience; register for a permanence or leave it, write in
 * the volunteers' chats. Always with the member's own rights, checked where the site checks them
 * (the API for the planning and the chats: apps/api/src/lib/mcpAccess.ts). Never the écoutes: no
 * tool reads a conversation or a transmission, and the API refuses their channels to these tokens.
 */

/** The volunteers' chats open to every member: the only channels a client may read or write in (same list in the API) */
const TEAM_CHANNELS = {
    "discussion-libre": {id: "1", name: "Discussion BE libre"},
    "chat-benevoles": {id: "benevoles", name: "Chat bénévoles"},
} as const;
type TeamChannel = keyof typeof TEAM_CHANNELS;
const TEAM_CHANNEL_KEYS = Object.keys(TEAM_CHANNELS) as [TeamChannel, ...TeamChannel[]];

const DAY = 86_400_000;
/** The planning's longest range, as the API allows (6 weeks) */
const MAX_RANGE_DAYS = 42;

const paris = new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const when = (value: string | Date | null | undefined) => value ? paris.format(new Date(value)) : null;

type ToolResult = {content: {type: "text"; text: string}[]; isError?: boolean};
const ok = (data: unknown): ToolResult => ({content: [{type: "text", text: typeof data === "string" ? data : JSON.stringify(data, null, 1)}]});
const refused = (text: string): ToolResult => ({content: [{type: "text", text}], isError: true});

/** A tool's answer, or its failure written out for the model (the API's French message) */
async function run(fn: () => Promise<unknown>): Promise<ToolResult> {
    try {
        return ok(await fn());
    } catch (e) {
        if (e instanceof McpApiError) return refused(e.message);
        if (e instanceof ToolRefusal) return refused(e.message);
        console.error("[mcp] tool failed:", e);
        return refused("Erreur inattendue de Solar.");
    }
}

class ToolRefusal extends Error {}

function requirePermission(p: McpPrincipal, permission: string, what: string) {
    if (!can(p.access.permissions, permission)) throw new ToolRefusal(`Votre rôle ne permet pas de voir ${what}.`);
}

/* ---------- The planning, as the API gives it ---------- */

interface ApiRegistration {status: string; withdrawalRequested?: boolean; user: {id: string; name: string}}
interface ApiSlot {id: string; role: string; part: string | null; startsAt: string | null; endsAt: string | null; goalCount: number; registrationsCount: number; registrations: ApiRegistration[]}
interface ApiEvent {id: string; title: string; description: string | null; start: string; end: string; cancelledAt: string | null; cancelReason: string | null; registrationDeadline: string | null; roleSlots: ApiSlot[]}

/** A permanence written out: when, its slots, who is on each (names only) */
function permanence(e: ApiEvent, me: string) {
    return {
        id: e.id,
        titre: e.title,
        ...(e.description ? {description: e.description} : {}),
        debut: when(e.start),
        fin: when(e.end),
        ...(e.cancelledAt ? {annulee: true, motifAnnulation: e.cancelReason} : {}),
        dateLimiteInscription: when(e.registrationDeadline),
        creneaux: e.roleSlots.map(s => ({
            id: s.id,
            role: s.role,
            ...(s.part ? {partie: s.part === "first" ? "première partie" : "seconde partie"} : {}),
            ...(s.startsAt ? {debut: when(s.startsAt), fin: when(s.endsAt)} : {}),
            objectif: s.goalCount,
            inscrits: s.registrationsCount,
            // Those who left the slot are no longer on it
            personnes: s.registrations.filter(r => r.status !== "removed").map(r => ({
                nom: r.user.id === me ? `${r.user.name} (vous)` : r.user.name,
                ...(r.status !== "confirmed" ? {statut: r.status === "pending" ? "demande en attente" : r.status} : {}),
                ...(r.withdrawalRequested ? {retraitDemande: true} : {}),
            })),
        })),
    };
}

/* ---------- The chats ---------- */

interface ApiMessage {id: number; content: string; timestamp: number; author: {name: string}; system?: boolean; internal?: boolean}

/** "<@id>" and "<#id>" as "@Name" and "#salon", as in the app's previews (never an écoute's number) */
async function readable(messages: ApiMessage[]): Promise<ApiMessage[]> {
    const ids = [...new Set(messages.flatMap(m => mentionedIds(m.content)))];
    const users = ids.length ? await prisma.user.findMany({where: {id: {in: ids}}, select: {id: true, name: true, displayUsername: true}}) : [];
    const names = new Map(users.map(u => [u.id, u.displayUsername || u.name]));
    return messages.map(m => ({...m, content: channelMentionsToText(mentionsToText(m.content, names))}));
}

/** The tools of one request, for the member behind its token */
export function buildMcpServer(p: McpPrincipal): McpServer {
    const server = new McpServer(
        {name: "solar", title: "Solar (Le Trèfle 2.0)", version: "1.0.0"},
        {
            instructions: "Solar is the volunteer platform of Le Trèfle 2.0, a French listening helpline. "
                + "You act for one signed-in volunteer, with exactly their rights. Content is in French; answer in the user's language. "
                + "Listening sessions (écoutes) are confidential: their content is never available here, only aggregate statistics. "
                + "Ask the user before any tool that registers, unregisters or posts a message.",
        },
    );
    const me = p.access.userId;
    const writes = hasScope(p, "solar:write");

    server.registerTool("whoami", {
        title: "Mon compte",
        description: "The signed-in volunteer: name, roles and what they may do in Solar.",
        inputSchema: z.object({}),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async () => run(async () => {
        const user = await prisma.user.findUnique({where: {id: me}, select: {name: true, displayUsername: true, email: true}});
        return {
            nom: user?.name,
            pseudo: user?.displayUsername ?? null,
            email: p.scopes.has("email") ? user?.email : undefined,
            roles: p.access.roles,
            proprietaire: p.access.isOwner || undefined,
            permissions: p.access.permissions.map(id => PERMISSION_METADATA[id]?.label ?? id),
            ...(p.access.needsTwoFactor ? {note: "Certaines permissions sont suspendues tant que la double authentification n'est pas activée."} : {}),
            accesDeCetteApplication: writes ? "lecture et actions" : "lecture seule",
        };
    }));

    server.registerTool("list_permanences", {
        title: "Planning des permanences",
        description: "Permanences (listening shifts) starting in a date range, with their slots and who is registered on each. "
            + `Defaults to the next 14 days; at most ${MAX_RANGE_DAYS} days.`,
        inputSchema: z.object({
            from: z.iso.date().optional().describe("First day, YYYY-MM-DD (default: today)"),
            to: z.iso.date().optional().describe("Last day included, YYYY-MM-DD (default: 14 days after from)"),
        }),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async ({from, to}) => run(async () => {
        const start = from ? new Date(`${from}T00:00:00`) : new Date(new Date().setHours(0, 0, 0, 0));
        const end = to ? new Date(new Date(`${to}T00:00:00`).getTime() + DAY) : new Date(start.getTime() + 14 * DAY);
        if (end <= start) throw new ToolRefusal("La fin de la période doit suivre son début.");
        if (end.getTime() - start.getTime() > MAX_RANGE_DAYS * DAY) throw new ToolRefusal(`Une période de ${MAX_RANGE_DAYS} jours au plus.`);
        const {events} = await callApi<{events: ApiEvent[]}>(p.token, "GET",
            `/v1/events?from=${encodeURIComponent(start.toISOString())}&to=${encodeURIComponent(end.toISOString())}`);
        return events.length ? events.map(e => permanence(e, me)) : "Aucune permanence sur cette période.";
    }));

    server.registerTool("get_permanence", {
        title: "Une permanence",
        description: "One permanence by its id: its slots and who is registered on each.",
        inputSchema: z.object({id: z.string().min(1).max(64).describe("The permanence's id (from list_permanences)")}),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async ({id}) => run(async () => {
        const {event} = await callApi<{event: ApiEvent}>(p.token, "GET", `/v1/events/${encodeURIComponent(id)}`);
        return permanence(event, me);
    }));

    server.registerTool("my_permanences", {
        title: "Mes permanences",
        description: "The permanences the volunteer is registered for (or asked to join) that are not over yet.",
        inputSchema: z.object({}),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async () => run(async () => {
        const {registrations} = await callApi<{registrations: {eventId: string; roleSlotId: string; status: string; withdrawalRequested: boolean}[]}>(
            p.token, "GET", "/v1/events/registrations/mine");
        if (!registrations.length) return "Vous n'êtes inscrit(e) à aucune permanence à venir.";
        const ids = [...new Set(registrations.map(r => r.eventId))].slice(0, 30);
        const events = await Promise.all(ids.map(id => callApi<{event: ApiEvent}>(p.token, "GET", `/v1/events/${encodeURIComponent(id)}`)));
        return events.map(({event}) => event).sort((a, b) => a.start.localeCompare(b.start)).map(event => {
            const mine = registrations.filter(r => r.eventId === event.id);
            return {
                id: event.id,
                titre: event.title,
                debut: when(event.start),
                fin: when(event.end),
                ...(event.cancelledAt ? {annulee: true} : {}),
                mesCreneaux: mine.map(r => {
                    const slot = event.roleSlots.find(s => s.id === r.roleSlotId);
                    return {
                        creneauId: r.roleSlotId,
                        role: slot?.role,
                        ...(slot?.part ? {partie: slot.part === "first" ? "première partie" : "seconde partie"} : {}),
                        statut: r.status === "confirmed" ? "inscrit(e)" : r.status === "pending" ? "demande en attente" : r.status,
                        ...(r.withdrawalRequested ? {retraitDemande: true} : {}),
                    };
                }),
            };
        });
    }));

    server.registerTool("list_team_channels", {
        title: "Chats bénévoles",
        description: "The volunteers' chats this client can read: their key, name and latest message. Listening sessions are not chats and are never listed.",
        inputSchema: z.object({}),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async () => run(async () => {
        const {channels} = await callApi<{channels: {id: string; name: string; unread: boolean; mentions: number; latest: {author: string; preview: string; at: string} | null}[]}>(
            p.token, "GET", "/v1/channels/shared");
        return TEAM_CHANNEL_KEYS.map(key => {
            const c = channels.find(x => x.id === TEAM_CHANNELS[key].id);
            return {
                cle: key,
                nom: TEAM_CHANNELS[key].name,
                nonLu: c?.unread ?? false,
                mentions: c?.mentions ?? 0,
                dernierMessage: c?.latest ? {auteur: c.latest.author, apercu: c.latest.preview, le: when(c.latest.at)} : null,
            };
        });
    }));

    server.registerTool("read_team_channel", {
        title: "Lire un chat bénévoles",
        description: "The latest messages of a volunteers' chat, oldest first.",
        inputSchema: z.object({
            channel: z.enum(TEAM_CHANNEL_KEYS).describe("Which chat (from list_team_channels)"),
            limit: z.number().int().min(1).max(100).optional().describe("How many messages (default 30)"),
        }),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async ({channel, limit}) => run(async () => {
        // Oldest first already
        const messages = await callApi<ApiMessage[]>(p.token, "GET", `/v1/messages/${TEAM_CHANNELS[channel].id}?limit=${limit ?? 30}`);
        if (!messages.length) return "Aucun message.";
        return (await readable(messages.filter(m => !m.internal))).map(m => ({
            auteur: m.system ? "Solar" : m.author.name,
            le: when(new Date(m.timestamp)),
            message: m.content,
        }));
    }));

    server.registerTool("listening_statistics", {
        title: "Statistiques des écoutes",
        description: "Aggregate statistics of the listening sessions over a period (counts, durations, categories, anonymous feedback). Never their content. Requires the statistics permission.",
        inputSchema: z.object({
            start: z.iso.date().describe("First day, YYYY-MM-DD"),
            end: z.iso.date().describe("Last day included, YYYY-MM-DD"),
        }),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async ({start, end}) => run(async () => {
        requirePermission(p, "management.view_stats", "les statistiques");
        const query = new URLSearchParams({start: new Date(`${start}T00:00:00`).toISOString(), end: new Date(`${end}T23:59:59`).toISOString()});
        return callApi(p.token, "GET", `/v1/admin/stats?${query}`);
    }));

    server.registerTool("site_audience", {
        title: "Audience du site",
        description: "Visits of the public website over the last 7, 30, 90 or 365 days: totals, change from the period before, sources, pages, journeys, devices, regions. Requires the audience permission.",
        inputSchema: z.object({days: z.union([z.literal(7), z.literal(30), z.literal(90), z.literal(365)]).optional().describe("Period in days (default 30)")}),
        annotations: {readOnlyHint: true, openWorldHint: false},
    }, async ({days}) => run(async () => {
        requirePermission(p, "management.view_audience", "l'audience du site");
        const {days: daily, ...summary} = summarizeAudience(await loadAudienceReport((days ?? 30) as AudiencePeriod));
        // Day by day up to a month; past that, the months of the three years' comparison say more
        return {...summary, days: (days ?? 30) <= 31 ? daily : undefined};
    }));

    if (!writes) return server;

    server.registerTool("register_for_permanence", {
        title: "M'inscrire à une permanence",
        description: "Registers the volunteer on a permanence, in a slot of one of their roles (or the slot given). "
            + "After the registration deadline it becomes a request a manager approves. Confirm with the user first.",
        inputSchema: z.object({
            permanenceId: z.string().min(1).max(64),
            slotId: z.string().min(1).max(191).optional().describe("A slot id from get_permanence (default: a free slot of the volunteer's role)"),
            part: z.enum(["first", "second"]).optional().describe("For split permanences: first or second part"),
        }),
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false},
    }, async ({permanenceId, slotId, part}) => run(async () => {
        const {registration} = await callApi<{registration: {status: string}}>(p.token, "POST",
            `/v1/events/${encodeURIComponent(permanenceId)}/register`, {roleSlotId: slotId, part});
        return registration?.status === "pending"
            ? "Demande d'inscription envoyée : la date limite est passée, un(e) responsable doit la valider."
            : "Inscription confirmée.";
    }));

    server.registerTool("unregister_from_permanence", {
        title: "Me désinscrire d'une permanence",
        description: "Removes the volunteer from a permanence (or asks a manager, after the deadline). Confirm with the user first.",
        inputSchema: z.object({
            permanenceId: z.string().min(1).max(64),
            slotId: z.string().min(1).max(191).optional().describe("The slot to leave (default: the volunteer's slot)"),
            part: z.enum(["first", "second"]).optional(),
        }),
        annotations: {readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false},
    }, async ({permanenceId, slotId, part}) => run(async () => {
        const {registration} = await callApi<{registration: {withdrawalRequested?: boolean} | null}>(p.token, "POST",
            `/v1/events/${encodeURIComponent(permanenceId)}/unregister`, {roleSlotId: slotId, part});
        return registration?.withdrawalRequested
            ? "Demande de retrait envoyée : la date limite est passée, un(e) responsable doit la valider."
            : "Désinscription faite.";
    }));

    server.registerTool("post_team_message", {
        title: "Écrire dans un chat bénévoles",
        description: "Posts a message, as the volunteer, in a volunteers' chat. Everyone in that chat sees it under the volunteer's name. Confirm the exact text with the user first.",
        inputSchema: z.object({
            channel: z.enum(TEAM_CHANNEL_KEYS),
            content: z.string().min(1).max(2000),
        }),
        annotations: {readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: true},
    }, async ({channel, content}) => run(async () => {
        await callApi(p.token, "POST", "/v1/messages", {channelId: TEAM_CHANNELS[channel].id, content});
        return `Message publié dans « ${TEAM_CHANNELS[channel].name} ».`;
    }));

    return server;
}
