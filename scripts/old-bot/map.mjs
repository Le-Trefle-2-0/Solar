/**
 * How the old Discord bot's data (Letrefle-bot, a SQLite file kept by Sequelize) becomes Solar's.
 * Pure functions: scripts/import-old-bot.ts reads the file and writes the database.
 *
 * - historics (closed écoutes) → ticket, finished (« Terminée »), with the transmission
 *   (problématique, observations, complément → info, catégories) and the volunteer when their
 *   Discord account is linked to Solar. The person stays a pseudonym: the old bot stored the SHA-256
 *   of their Discord id, which Solar converts to its keyed hash (pseudonym.ts), so vigilances and
 *   the 30-day rule follow them across both bots.
 * - reports (vigilances: Troll, Chantage affectif…) → vigilance, on the same keyed hash.
 * - services (when a volunteer was available) → permanence_presence, on the permanence of the
 *   planning they fall in; those outside any permanence are left out.
 * - Live state (tickets, availables, spectators, opens, reopens) is not imported: close the
 *   old bot's écoutes before the switch-over.
 *
 * Every row keeps a key from the old one (its id and creation date: ids start again in each
 * file), so running the import again adds only what is new.
 */

export const LEGACY_SOURCE = 'letrefle-bot';

const SHA256_HEX = /^[0-9a-f]{64}$/;
const DISCORD_ID = /^\d{15,22}$/;

/** A Sequelize date column (ISO text, or « 2022-07-04 12:00:00.000 +00:00 ») or a ms timestamp. */
export function toDate(value) {
    if (value === null || value === undefined || value === '') return null;
    if (typeof value === 'number' || typeof value === 'bigint' || /^\d{10,13}$/.test(String(value))) {
        const n = Number(value);
        const d = new Date(n < 1e12 ? n * 1000 : n);
        return Number.isNaN(d.getTime()) ? null : d;
    }
    const d = new Date(String(value).replace(' +00:00', 'Z').replace(' ', 'T'));
    return Number.isNaN(d.getTime()) ? null : d;
}

const text = (value, max) => {
    if (value === null || value === undefined) return null;
    const s = String(value).trim();
    if (!s) return null;
    return max ? s.slice(0, max) : s;
};

/** A row's key: its id and creation date, as ids start again from 1 in every database file. */
export function legacyKey(row) {
    const created = toDate(row.createdAt);
    return `${row.id}-${created ? created.getTime().toString(36) : '0'}`;
}

/** The old bot's categories: a JSON array as text. */
export function parseCategories(value) {
    if (!value) return [];
    try {
        const list = JSON.parse(String(value));
        return Array.isArray(list) ? list.filter(c => typeof c === 'string' && c.trim()).map(c => c.trim()) : [];
    } catch {
        return [];
    }
}

/**
 * The person's pseudonym from the old bot's owner id: its SHA-256 (what the old bot stored) is
 * converted by `upgrade` (upgradeLegacyHash); a raw Discord id, as in very old rows, is hashed by
 * `pseudonymize`. Neither: null (the écoute is imported without a person to follow).
 */
export function personHash(ownerId, {upgrade, pseudonymize}) {
    const v = text(ownerId);
    if (!v) return null;
    if (v.startsWith('h1:')) return v;
    if (SHA256_HEX.test(v)) return upgrade(v);
    if (DISCORD_ID.test(v)) return pseudonymize(v);
    return null;
}

/**
 * A closed écoute as a Solar ticket, or null with a reason.
 * `volunteerOf` gives the Solar user of a volunteer's Discord id (or null).
 */
export function mapHistoric(row, {upgrade, pseudonymize, volunteerOf}) {
    const opened = toDate(row.openTimestamp) ?? toDate(row.createdAt);
    if (!opened) return {skip: 'no_date'};
    const closed = toDate(row.closeTimestamp) ?? toDate(row.updatedAt) ?? opened;
    const hash = personHash(row.ownerID, {upgrade, pseudonymize});
    const volunteerDiscordId = text(row.attributed);
    return {
        ticket: {
            // Without a person (very old rows): a value of its own, so it is never linked to anyone
            discordUserID: hash ?? `legacy:${LEGACY_SOURCE}:${legacyKey(row)}`,
            createdAt: opened,
            updatedAt: closed < opened ? opened : closed,
            assignedUserId: volunteerDiscordId && DISCORD_ID.test(volunteerDiscordId) ? volunteerOf(volunteerDiscordId) : null,
            statusName: 'commented',
            statusLabel: 'Terminée',
            source: 'discord',
            problematic: text(row.problematic),
            observations: text(row.observations),
            info: text(row.complement),
            categories: parseCategories(row.categories),
            metadata: {
                legacy: {
                    source: LEGACY_SOURCE,
                    key: legacyKey(row),
                    ticketID: text(row.ticketID),
                    durationMs: row.duration === null || row.duration === undefined ? null : Number(row.duration),
                    // Taken in charge, even when the volunteer has no Solar account (statistics)
                    attended: !!volunteerDiscordId,
                },
            },
        },
        volunteerUnknown: !!volunteerDiscordId && DISCORD_ID.test(volunteerDiscordId) && !volunteerOf(volunteerDiscordId),
    };
}

/** A report as a vigilance, or null with a reason. Its id is derived from the old one. */
export function mapReport(row, {upgrade, pseudonymize}) {
    const hash = personHash(row.userID, {upgrade, pseudonymize});
    if (!hash) return {skip: 'no_person'};
    const reason = text(row.reason, 64);
    if (!reason) return {skip: 'no_reason'};
    return {
        vigilance: {
            id: `legacybot_r${legacyKey(row)}`,
            requesterHash: hash,
            category: reason,
            note: 'Importée de l\'ancien bot Discord',
            createdAt: toDate(row.timestamp) ?? toDate(row.createdAt) ?? new Date(),
        },
    };
}

/**
 * When a volunteer was available, as a presence on the permanence it falls in.
 * `permanenceAt(start, end)` gives the id of the permanence that overlaps it most (or null).
 */
export function mapService(row, {volunteerOf, permanenceAt}) {
    const start = toDate(row.startTimestamp);
    const end = toDate(row.endTimestamp);
    if (!start || !end || end <= start) return {skip: 'unfinished'};
    const discordId = text(row.userID);
    const userId = discordId && DISCORD_ID.test(discordId) ? volunteerOf(discordId) : null;
    if (!userId) return {skip: 'volunteer_unknown'};
    const eventId = permanenceAt(start, end);
    if (!eventId) return {skip: 'no_permanence'};
    return {presence: {id: `legacybot_s${legacyKey(row)}`, eventId, userId, joinedAt: start, leftAt: end}};
}

/** The permanence overlapping [start, end] the most, among {id, start, end} sorted by start. */
export function bestOverlap(events, start, end) {
    let best = null;
    let bestMs = 0;
    for (const e of events) {
        if (e.start >= end) break;
        const ms = Math.min(e.end.getTime(), end.getTime()) - Math.max(e.start.getTime(), start.getTime());
        if (ms > bestMs) {
            best = e.id;
            bestMs = ms;
        }
    }
    return best;
}
