import prisma from "@/lib/prisma";

/*
 * Interviews held on Microsoft Teams (Recrutement › Entretiens), through Microsoft Graph.
 *
 * Teams is only where the call takes place: Solar still offers the times, books, moves, cancels
 * and writes every e-mail. At each booking, Solar adds an event with a Teams meeting to ONE
 * calendar, the organizer's (a mailbox of the association, chosen with the setting), WITHOUT
 * attendees: Microsoft sends no invitation, and gets neither the person's name nor their address
 * (the subject names the recruitment only). The meeting's link goes out in Solar's e-mails.
 *
 * The app registered in the association's Microsoft Entra ID (env MS_TENANT_ID, MS_CLIENT_ID,
 * MS_CLIENT_SECRET) needs the application permission Calendars.ReadWrite, granted by an admin
 * (it can be limited to the organizer's mailbox in Exchange). Server code only.
 *
 * When Teams fails (not set up, Graph down), the interview stays in Solar's own call: it is
 * never lost for it.
 */

export const VISIO_KEY = "recruitment.visio";
export const TEAMS_ORGANIZER_KEY = "recruitment.teams_organizer";
export type Visio = "solar" | "teams";

const GRAPH = "https://graph.microsoft.com/v1.0";

/** The Entra app's settings are in the environment. */
export const teamsConfigured = () => !!(process.env.MS_TENANT_ID && process.env.MS_CLIENT_ID && process.env.MS_CLIENT_SECRET);

/** Where interviews take place, and the Teams organizer (both set in the configuration). */
export async function visioSettings(): Promise<{visio: Visio; organizer: string | null}> {
    try {
        const rows = await prisma.settings.findMany({where: {key: {in: [VISIO_KEY, TEAMS_ORGANIZER_KEY]}}});
        const get = (key: string) => rows.find(r => r.key === key)?.value || null;
        return {visio: get(VISIO_KEY) === "teams" ? "teams" : "solar", organizer: get(TEAMS_ORGANIZER_KEY)};
    } catch {
        return {visio: "solar", organizer: null};
    }
}

/** Teams is chosen, set up, and has an organizer: the next bookings go there. */
export async function usesTeams(): Promise<string | null> {
    const {visio, organizer} = await visioSettings();
    return visio === "teams" && organizer && teamsConfigured() ? organizer : null;
}

let token: {value: string; until: number} | null = null;

/** An app-only token for Graph (client credentials), kept until a minute before it expires. */
async function graphToken(): Promise<string> {
    if (token && Date.now() < token.until) return token.value;
    const response = await fetch(`https://login.microsoftonline.com/${encodeURIComponent(process.env.MS_TENANT_ID!)}/oauth2/v2.0/token`, {
        method: "POST",
        headers: {"Content-Type": "application/x-www-form-urlencoded"},
        body: new URLSearchParams({
            client_id: process.env.MS_CLIENT_ID!,
            client_secret: process.env.MS_CLIENT_SECRET!,
            scope: "https://graph.microsoft.com/.default",
            grant_type: "client_credentials",
        }),
        signal: AbortSignal.timeout(10_000),
        cache: "no-store",
    });
    const body = await response.json().catch(() => ({})) as {access_token?: string; expires_in?: number; error?: string; error_description?: string};
    if (!response.ok || !body.access_token) {
        throw new Error(`token refused (${response.status}${body.error ? `, ${body.error}` : ""})`);
    }
    token = {value: body.access_token, until: Date.now() + Math.max(60, (body.expires_in ?? 3600) - 60) * 1000};
    return token.value;
}

async function graph(method: string, path: string, body?: unknown): Promise<Response> {
    return fetch(`${GRAPH}${path}`, {
        method,
        headers: {Authorization: `Bearer ${await graphToken()}`, ...(body ? {"Content-Type": "application/json"} : {})},
        body: body ? JSON.stringify(body) : undefined,
        signal: AbortSignal.timeout(15_000),
        cache: "no-store",
    });
}

/** Graph's error code and message, for the logs and the configuration's test. */
async function graphError(response: Response) {
    const body = await response.json().catch(() => null) as {error?: {code?: string; message?: string}} | null;
    return `${response.status}${body?.error?.code ? ` ${body.error.code}` : ""}${body?.error?.message ? `: ${body.error.message}` : ""}`;
}

const user = (organizer: string) => `/users/${encodeURIComponent(organizer)}`;
/** Graph wants a local date-time and its zone: UTC here, without the « Z ». */
const graphTime = (d: Date) => ({dateTime: d.toISOString().replace(/Z$/, ""), timeZone: "UTC"});

/** A Teams link from Microsoft, and nothing else, goes into the e-mails. */
const isTeamsLink = (url: unknown): url is string => {
    if (typeof url !== "string") return false;
    try {
        const u = new URL(url);
        return u.protocol === "https:" && /(^|\.)teams\.(microsoft|live)\.com$/.test(u.hostname);
    } catch {
        return false;
    }
};

export type TeamsMeeting = {joinUrl: string; eventId: string; organizer: string};

/** Creates the interview's Teams meeting in the organizer's calendar; null if it could not be. */
export async function createTeamsMeeting(organizer: string, slot: {startsAt: Date; durationMin: number}, recruitment: string): Promise<TeamsMeeting | null> {
    try {
        const end = new Date(slot.startsAt.getTime() + slot.durationMin * 60_000);
        const response = await graph("POST", `${user(organizer)}/events`, {
            subject: `Entretien de recrutement : ${recruitment}`.slice(0, 255),
            body: {contentType: "text", content: "Entretien réservé dans Solar. Le lien de la réunion est envoyé par Solar ; Microsoft n'envoie aucune invitation."},
            start: graphTime(slot.startsAt),
            end: graphTime(end),
            isOnlineMeeting: true,
            onlineMeetingProvider: "teamsForBusiness",
            showAs: "busy",
            isReminderOn: false,
            allowNewTimeProposals: false,
            responseRequested: false,
        });
        if (!response.ok) {
            console.error(`[teams] meeting not created: ${await graphError(response)}`);
            return null;
        }
        const event = await response.json() as {id?: string; onlineMeeting?: {joinUrl?: string} | null};
        let joinUrl = event.onlineMeeting?.joinUrl;
        // The link can come a moment after the event: asked once more
        if (!joinUrl && event.id) {
            const again = await graph("GET", `${user(organizer)}/events/${encodeURIComponent(event.id)}?$select=onlineMeeting`);
            if (again.ok) joinUrl = (await again.json() as {onlineMeeting?: {joinUrl?: string} | null}).onlineMeeting?.joinUrl;
        }
        if (!event.id || !isTeamsLink(joinUrl)) {
            console.error("[teams] meeting created without a Teams link");
            if (event.id) await cancelTeamsMeeting({eventId: event.id, organizer});
            return null;
        }
        return {joinUrl, eventId: event.id, organizer};
    } catch (e) {
        console.error("[teams] meeting not created:", e instanceof Error ? e.message : e);
        return null;
    }
}

/** Removes the meeting from the organizer's calendar (it has no attendees: nobody is notified). */
export async function cancelTeamsMeeting(meeting: {eventId: string | null; organizer: string | null}) {
    if (!meeting.eventId || !meeting.organizer || !teamsConfigured()) return;
    try {
        const response = await graph("DELETE", `${user(meeting.organizer)}/events/${encodeURIComponent(meeting.eventId)}`);
        if (!response.ok && response.status !== 404) console.error(`[teams] meeting not removed: ${await graphError(response)}`);
    } catch (e) {
        console.error("[teams] meeting not removed:", e instanceof Error ? e.message : e);
    }
}

/** The configuration's « Tester » : a token, and the organizer's calendar readable. */
export async function testTeams(organizer: string): Promise<{ok: true} | {ok: false; error: string}> {
    if (!teamsConfigured()) return {ok: false, error: "MS_TENANT_ID, MS_CLIENT_ID et MS_CLIENT_SECRET ne sont pas définis sur le serveur."};
    try {
        const response = await graph("GET", `${user(organizer)}/calendar?$select=id`);
        if (response.ok) return {ok: true};
        const error = await graphError(response);
        if (response.status === 404) return {ok: false, error: `Aucune boîte « ${organizer} » dans Microsoft 365 (${error}).`};
        if (response.status === 403) return {ok: false, error: `L'application n'a pas accès à cet agenda : il faut la permission Calendars.ReadWrite, accordée par un administrateur (${error}).`};
        return {ok: false, error};
    } catch (e) {
        return {ok: false, error: e instanceof Error ? e.message : String(e)};
    }
}
