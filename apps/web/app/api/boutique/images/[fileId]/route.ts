import {NextResponse} from "next/server";
import prisma from "@/lib/prisma";
import {isFileId} from "@/lib/security/fileAccess";
import {getFileMeta, getViewer, storageFetch} from "@/lib/storageClient";
import {can} from "@/lib/userPermissions";

const IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

type Ctx = {params: Promise<{fileId: string}>};

const notFound = () => NextResponse.json({error: "not_found"}, {status: 404});

/**
 * Photos of the shop's products, for anyone: only a file attached to a product as its photo is
 * served here, and that of a product not on sale only to the shop team. Every other stored
 * document stays behind /api/files.
 */
export async function GET(_req: Request, {params}: Ctx) {
    const {fileId} = await params;
    if (!isFileId(fileId)) return notFound();
    const image = await prisma.shopProductImage.findUnique({
        where: {fileId},
        select: {product: {select: {active: true}}},
    });
    if (!image) return notFound();
    if (!image.product.active) {
        const viewer = await getViewer();
        if (!viewer || !can(viewer.permissions, "shop.manage")) return notFound();
    }
    try {
        const meta = await getFileMeta(fileId);
        if (!meta || !IMAGE_TYPES.has(meta.mime)) return notFound();
        const res = await storageFetch(`/v1/files/${encodeURIComponent(fileId)}`);
        if (!res.ok || !res.body) return notFound();
        return new Response(res.body, {
            headers: {
                "content-type": meta.mime,
                "content-length": String(meta.size),
                "x-content-type-options": "nosniff",
                "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
                // A photo never changes under its id: a new photo is a new file
                "cache-control": image.product.active ? "public, max-age=86400, immutable" : "private, no-store",
            },
        });
    } catch (e) {
        console.error("[shop] image read failed:", e instanceof Error ? e.message : e);
        return NextResponse.json({error: "unavailable"}, {status: 502});
    }
}
