/**
 * Demo visits for Audience du site, on a local database only: 90 days of made-up visits of the public
 * site (sources, devices, countries and plausible journeys), to see the page and its charts before
 * real traffic. Their ids begin with "demo-".
 *
 *   npx tsx scripts/seed-audience-demo.ts           adds them (the previous demo visits replaced)
 *   npx tsx scripts/seed-audience-demo.ts --clean   removes them
 */
import prisma from "../lib/prisma";
import type {Prisma} from "../../../generated/prisma";
import {sourceOf} from "../lib/audience/classify";

const url = process.env.DATABASE_URL ?? "";
if (!/@(localhost|127\.0\.0\.1|\[::1\])[:/]/.test(url) || process.env.NODE_ENV === "production") {
    console.error("Refused: demo visits only go to a local database (DATABASE_URL on localhost).");
    process.exit(1);
}

const DAYS = 90;
const PER_DAY = 45;

/** A seeded random generator, the same demo every time */
let seed = 42;
const random = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
};
function pick<T>(weights: [T, number][]): T {
    const total = weights.reduce((s, [, w]) => s + w, 0);
    let r = random() * total;
    for (const [value, w] of weights) if ((r -= w) <= 0) return value;
    return weights[weights.length - 1][0];
}

const END = "__end";
/** Where a visitor goes from each page (END: the visit stops) */
const NEXT: Record<string, [string, number][]> = {
    "/": [[END, 30], ["/benevoles", 22], ["/don", 16], ["/faq", 12], ["/boutique", 8], ["/confidentialite", 3], ["/partner/fil-sante-jeunes", 3], ["/legal", 2], ["/newsletters/confirm", 1]],
    "/benevoles": [[END, 25], ["/benevoles/ecoutant-e", 40], ["/benevoles/moderation-discord", 18], ["/faq", 8], ["/", 9]],
    "/benevoles/ecoutant-e": [[END, 55], ["/benevoles", 20], ["/confidentialite/benevoles", 10], ["/faq", 10], ["/", 5]],
    "/benevoles/moderation-discord": [[END, 60], ["/benevoles", 25], ["/benevoles/ecoutant-e", 15]],
    "/don": [[END, 45], ["/don/success", 30], ["/faq", 10], ["/", 15]],
    "/don/success": [[END, 80], ["/", 15], ["/boutique", 5]],
    "/faq": [[END, 45], ["/", 20], ["/benevoles", 15], ["/don", 10], ["/confidentialite", 10]],
    "/boutique": [[END, 40], ["/boutique/t-shirt-trefle", 35], ["/boutique/tote-bag", 15], ["/", 10]],
    "/boutique/t-shirt-trefle": [[END, 45], ["/boutique/panier", 35], ["/boutique", 20]],
    "/boutique/tote-bag": [[END, 50], ["/boutique/panier", 30], ["/boutique", 20]],
    "/boutique/panier": [[END, 50], ["/boutique/commande/…", 35], ["/boutique", 15]],
    "/boutique/commande/…": [[END, 90], ["/", 10]],
    "/confidentialite": [[END, 70], ["/", 20], ["/legal", 10]],
    "/confidentialite/benevoles": [[END, 70], ["/benevoles/ecoutant-e", 30]],
    "/legal": [[END, 80], ["/", 20]],
    "/partner/fil-sante-jeunes": [[END, 50], ["/", 40], ["/faq", 10]],
    "/newsletters/confirm": [[END, 70], ["/", 30]],
};

/** Where visits come from, and the page they arrive on */
const ARRIVALS: {weight: number; referrer: string | null; utm?: [string, string, string]; entries: [string, number][]}[] = [
    {weight: 34, referrer: "google.fr", entries: [["/", 50], ["/benevoles", 15], ["/faq", 15], ["/don", 8], ["/benevoles/ecoutant-e", 7], ["/confidentialite", 5]]},
    {weight: 4, referrer: "bing.com", entries: [["/", 70], ["/faq", 30]]},
    {weight: 3, referrer: "qwant.com", entries: [["/", 70], ["/faq", 30]]},
    {weight: 3, referrer: "chatgpt.com", entries: [["/", 60], ["/faq", 25], ["/benevoles", 15]]},
    {weight: 22, referrer: null, entries: [["/", 80], ["/boutique", 8], ["/don", 7], ["/benevoles", 5]]},
    {weight: 8, referrer: "l.instagram.com", utm: ["instagram", "social", "recrutement"], entries: [["/benevoles", 70], ["/benevoles/ecoutant-e", 30]]},
    {weight: 6, referrer: "discord.com", entries: [["/", 60], ["/benevoles", 25], ["/boutique", 15]]},
    {weight: 4, referrer: "linkedin.com", entries: [["/benevoles", 60], ["/", 40]]},
    {weight: 3, referrer: "tiktok.com", entries: [["/", 100]]},
    {weight: 4, referrer: null, utm: ["newsletter", "email", "decembre"], entries: [["/don", 50], ["/boutique", 30], ["/", 20]]},
    {weight: 3, referrer: null, utm: ["google", "cpc", "dons-hiver"], entries: [["/don", 100]]},
    {weight: 4, referrer: "filsantejeunes.com", entries: [["/partner/fil-sante-jeunes", 60], ["/", 40]]},
    {weight: 2, referrer: "ecoute-etudiants.fr", entries: [["/", 100]]},
];

const DEVICES: [{device: string; browser: string; os: string}, number][] = [
    [{device: "mobile", browser: "Safari", os: "iOS"}, 34], [{device: "mobile", browser: "Chrome", os: "Android"}, 28],
    [{device: "mobile", browser: "Samsung Internet", os: "Android"}, 4], [{device: "desktop", browser: "Chrome", os: "Windows"}, 15],
    [{device: "desktop", browser: "Edge", os: "Windows"}, 5], [{device: "desktop", browser: "Firefox", os: "Windows"}, 3],
    [{device: "desktop", browser: "Safari", os: "macOS"}, 5], [{device: "tablet", browser: "Safari", os: "iOS"}, 4],
    [{device: "tablet", browser: "Chrome", os: "Android"}, 2],
];
const REGIONS: [string, number][] = [["FR", 82], ["BE", 5], ["CH", 3], ["CA", 3], ["RE", 2], ["LU", 1], ["MA", 1], ["GP", 1], ["Europe", 1], ["America", 1]];
const LANGUAGES: [string, number][] = [["fr", 92], ["en", 6], ["es", 1], ["de", 1]];
/** Visits by hour (France): evenings weigh more, the listening service's hours */
const HOURS: [number, number][] = Array.from({length: 24}, (_, h) => [h, h < 7 ? 1 : h < 12 ? 4 : h < 18 ? 6 : h < 23 ? 9 : 3] as [number, number]);

async function main() {
    const removed = await prisma.siteVisit.deleteMany({where: {id: {startsWith: "demo-"}}});
    if (process.argv.includes("--clean")) {
        console.log(`${removed.count} demo visits removed.`);
        return;
    }

    const visits: Prisma.SiteVisitCreateManyInput[] = [];
    const pages: Prisma.SitePageViewCreateManyInput[] = [];
    const now = Date.now();
    let n = 0;
    for (let day = DAYS; day >= 0; day--) {
        const date = new Date(now - day * 24 * 3600_000);
        // Weekends a little quieter, and a slow rise over the period
        const weekday = date.getUTCDay();
        const count = Math.round(PER_DAY * (weekday === 0 || weekday === 6 ? 0.75 : 1) * (0.8 + 0.4 * (DAYS - day) / DAYS) * (0.8 + random() * 0.4));
        for (let i = 0; i < count; i++) {
            const start = new Date(date);
            start.setUTCHours(pick(HOURS) - 1, Math.floor(random() * 60), Math.floor(random() * 60), 0);
            if (start.getTime() > now) continue;
            const arrival = pick(ARRIVALS.map(a => [a, a.weight] as [typeof a, number]));
            const entry = pick(arrival.entries);
            const id = `demo-${String(++n).padStart(8, "0")}-${Math.floor(random() * 1e8).toString(36)}`;
            const path = [entry];
            while (path.length < 12) {
                const next = pick(NEXT[path[path.length - 1]] ?? [[END, 1]]);
                if (next === END) break;
                path.push(next);
            }
            let at = start.getTime();
            path.forEach((p, position) => {
                const durationMs = Math.round(5_000 + random() * (p.startsWith("/benevoles/") || p === "/faq" ? 150_000 : 60_000));
                pages.push({visitId: id, position: position + 1, path: p, at: new Date(at), durationMs});
                at += durationMs + 1_000;
            });
            const tech = pick(DEVICES);
            const [utmSource, utmMedium, utmCampaign] = arrival.utm ?? [null, null, null];
            visits.push({
                id, startedAt: start, lastAt: new Date(at), pageCount: path.length, entryPath: entry,
                source: sourceOf(arrival.referrer, {source: utmSource, medium: utmMedium, campaign: utmCampaign}),
                referrerHost: arrival.referrer, utmSource, utmMedium, utmCampaign,
                ...tech, region: pick(REGIONS), language: pick(LANGUAGES),
            });
        }
    }
    for (let i = 0; i < visits.length; i += 1000) await prisma.siteVisit.createMany({data: visits.slice(i, i + 1000)});
    for (let i = 0; i < pages.length; i += 2000) await prisma.sitePageView.createMany({data: pages.slice(i, i + 2000)});
    console.log(`${visits.length} demo visits and ${pages.length} pages added over ${DAYS} days (${removed.count} previous ones replaced).`);
}

main().finally(() => prisma.$disconnect());
