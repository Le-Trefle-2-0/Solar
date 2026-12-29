import {isSlug} from "@/lib/shop";
import {getPublicProduct} from "@/lib/shopServer";
import {discordCardResponse} from "@/lib/share/discord-card";
import {productCard} from "@/lib/share/previews";

export const dynamic = "force-dynamic";

/** Discord's card for a product on sale */
export async function GET(_req: Request, {params}: {params: Promise<{slug: string}>}) {
    const {slug} = await params;
    const product = isSlug(slug) ? await getPublicProduct(slug) : null;
    return product ? discordCardResponse(productCard(product), "public, max-age=300") : new Response(null, {status: 404});
}
