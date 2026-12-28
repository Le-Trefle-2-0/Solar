import {readFile} from "node:fs/promises";
import {join} from "node:path";
import {SHARE_PAGES} from "@/lib/share/pages";
import {sharePicture} from "@/lib/share/picture";

// Drawn once, when the site is built: an app that fetches a preview does not wait long
export const dynamic = "force-static";
export const dynamicParams = false;

export function generateStaticParams() {
    return Object.keys(SHARE_PAGES).map(key => ({name: `${key}.png`}));
}

export async function GET(_req: Request, {params}: {params: Promise<{name: string}>}) {
    const page = SHARE_PAGES[(await params).name.replace(/\.png$/, "")];
    const logo = page.logo && `data:image/png;base64,${(await readFile(join(process.cwd(), "public", page.logo))).toString("base64")}`;
    return sharePicture({...page, logo});
}
