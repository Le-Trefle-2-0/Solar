import {getRecruitmentById} from "@/lib/recruitmentQueries";
import {discordCardResponse} from "@/lib/share/discord-card";
import {sharePicture} from "@/lib/share/picture";
import {recruitmentCard} from "@/lib/share/previews";
import {shorten} from "@/lib/share/text";

export const dynamic = "force-dynamic";

/** The pictures already drawn, by recruitment: drawing one takes a moment, and anyone may ask for it */
const drawn = new Map<string, {version: number; png: Promise<ArrayBuffer>}>();
const MAX_DRAWN = 50;

/** A recruitment's Discord card and picture */
export async function GET(_req: Request, {params}: {params: Promise<{id: string; file: string}>}) {
    const {id, file} = await params;
    if (file !== "carte.json" && file !== "image.png") return new Response(null, {status: 404});
    const recruitment = await getRecruitmentById(id);
    if (!recruitment) return new Response(null, {status: 404});
    if (file === "carte.json") return discordCardResponse(recruitmentCard(recruitment), "public, max-age=300");

    const version = recruitment.updatedAt.getTime();
    let picture = drawn.get(id);
    if (picture?.version !== version) {
        const png = sharePicture({headline: shorten(recruitment.title, 80), art: "team"}).then(r => r.arrayBuffer());
        png.catch(() => drawn.delete(id));
        picture = {version, png};
        drawn.delete(id);
        drawn.set(id, picture);
        if (drawn.size > MAX_DRAWN) drawn.delete(drawn.keys().next().value!);
    }
    return new Response(await picture.png, {headers: {"content-type": "image/png", "cache-control": "public, max-age=86400"}});
}
