/**
 * The emoji list of the emoji pickers, from the emojibase-data package instead of a CDN: the écoute
 * inside Discord may only reach its own site (Discord's relay blocks every other address), and no
 * other site learns that someone opened a picker. Not under /api: in Discord, /api goes to the API.
 */

const SOURCES: Record<string, () => Promise<{default: unknown}>> = {
    "fr/data.json": () => import("emojibase-data/fr/data.json"),
    "fr/messages.json": () => import("emojibase-data/fr/messages.json"),
    "en/data.json": () => import("emojibase-data/en/data.json"),
    "en/messages.json": () => import("emojibase-data/en/messages.json"),
};

export async function GET(_req: Request, {params}: {params: Promise<{locale: string; file: string}>}) {
    const {locale, file} = await params;
    const source = SOURCES[`${locale}/${file}`];
    if (!source) return new Response("Not found", {status: 404});
    const body = JSON.stringify((await source()).default);
    return new Response(body, {
        headers: {
            "content-type": "application/json; charset=utf-8",
            // Changes only with the package: the picker keeps its copy until then
            etag: `"emojibase-${locale}-${file}-${body.length}"`,
            "cache-control": "public, max-age=86400",
        },
    });
}
