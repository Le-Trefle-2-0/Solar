import Link from "next/link";
import {constructMetadata} from "@/lib/metadata";
import {SHARE_PAGES, solarShareKey} from "@/lib/share/pages";

type Props = {params: Promise<{path?: string[]}>};

const shareOf = async (params: Props["params"]) => solarShareKey(`/${((await params).path ?? []).join("/")}`);

export async function generateMetadata({params}: Props) {
    const share = await shareOf(params);
    return constructMetadata({title: SHARE_PAGES[share].title, description: SHARE_PAGES[share].description, noIndex: true, brand: "solar", share});
}

/**
 * What an app that fetches the preview of a link to Solar gets instead of the sign-in page
 * (next.config.ts): which page it is, in fixed words. It reads nothing, not even the session.
 */
export default async function SolarPreviewPage({params}: Props) {
    const page = SHARE_PAGES[await shareOf(params)];
    return (
        <main id="contenu" className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center gap-4 p-8 text-center">
            <h1 className="text-3xl font-semibold">{page.title}</h1>
            <p>{page.description}</p>
            <Link href="/auth/sign-in" className="underline">Se connecter</Link>
        </main>
    );
}
