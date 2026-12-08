/**
 * Audience du site › Historique: reads counter.dev's export, the CSV of its download button
 * ("dimension,type,count", one line per value: date,2024-05-12,14 · ref,www.google.com,3166 ·
 * country,fr,8753 …). counter.dev keeps counts only: the visits of each day, and for the other
 * dimensions totals over the exported period, without dates. Pure, tested (audience.test.ts).
 */

/** The dimensions counter.dev exports, and what each is called here */
export const COUNTER_DIMENSIONS: Record<string, string> = {
    ref: "Sites d'origine",
    page: "Pages",
    loc: "Pages d'arrivée",
    country: "Pays",
    device: "Appareils",
    platform: "Systèmes",
    browser: "Navigateurs",
    lang: "Langues",
    screen: "Écrans",
    hour: "Heures",
    weekday: "Jours de la semaine",
};

export type CounterExport = {
    /** Visits of each day, YYYY-MM-DD */
    days: Map<string, number>;
    totals: {dimension: string; key: string; count: number}[];
    /** Lines left out (unknown dimension, malformed) */
    skipped: number;
};

export class CounterImportError extends Error {}

/** The largest file accepted (under the 1 MB of a server action): a whole history is a few dozen kilobytes */
export const COUNTER_MAX_BYTES = 900 * 1024;
const MAX_LINES = 100_000;
const MAX_COUNT = 100_000_000;

export function parseCounterCsv(text: string): CounterExport {
    if (text.length > COUNTER_MAX_BYTES) throw new CounterImportError("Fichier trop volumineux pour un export de counter.dev.");
    const lines = text.replace(/^\uFEFF/, "").split(/\r?\n/).filter(l => l.trim());
    if (lines[0]?.trim().toLowerCase() !== "dimension,type,count") {
        throw new CounterImportError("Ce n'est pas un export de counter.dev : sa première ligne doit être « dimension,type,count ».");
    }
    if (lines.length > MAX_LINES) throw new CounterImportError("Trop de lignes pour un export de counter.dev.");

    const days = new Map<string, number>();
    const totals = new Map<string, {dimension: string; key: string; count: number}>();
    let skipped = 0;
    for (const line of lines.slice(1)) {
        // counter.dev doesn't quote: the dimension before the first comma, the count after the last
        const first = line.indexOf(",");
        const last = line.lastIndexOf(",");
        const dimension = line.slice(0, first).trim();
        const key = line.slice(first + 1, last).trim();
        const count = Number(line.slice(last + 1).trim());
        if (first < 0 || last <= first || !Number.isInteger(count) || count < 0 || count > MAX_COUNT) {
            skipped++;
            continue;
        }
        if (dimension === "date") {
            if (!/^\d{4}-\d{2}-\d{2}$/.test(key) || Number.isNaN(Date.parse(key))) {
                skipped++;
                continue;
            }
            days.set(key, (days.get(key) ?? 0) + count);
            continue;
        }
        if (!(dimension in COUNTER_DIMENSIONS) || !key || key.length > 255) {
            skipped++;
            continue;
        }
        const id = `${dimension}\u0000${key}`;
        const t = totals.get(id);
        if (t) t.count += count;
        else totals.set(id, {dimension, key, count});
    }
    if (!days.size) throw new CounterImportError("Aucune visite datée dans ce fichier : exportez une période de counter.dev qui en contient.");
    return {days, totals: [...totals.values()], skipped};
}
