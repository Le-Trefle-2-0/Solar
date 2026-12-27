import {discordCardResponse} from "@/lib/share/discord-card";
import {SHARE_PAGES} from "@/lib/share/pages";

export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return Object.keys(SHARE_PAGES).map(key => ({name: `${key}.json`}));
}

/** Discord's card for a page with fixed texts */
export async function GET(_req: Request, {params}: {params: Promise<{name: string}>}) {
    const key = (await params).name.replace(/\.json$/, "");
    const page = SHARE_PAGES[key];
    return discordCardResponse({
        ...page,
        image: {url: `/apercu/image/${key}.png?v=${process.env.NEXT_PUBLIC_APP_VERSION ?? ""}`, alt: page.headline.replace("\n", " ")},
    });
}
