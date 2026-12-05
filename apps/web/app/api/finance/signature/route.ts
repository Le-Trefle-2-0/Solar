import {NextResponse} from "next/server";
import {can, getAccess} from "@/lib/userPermissions";
import {getBillingConfig} from "@/lib/billingServer";
import {getFileMeta, storageFetch} from "@/lib/storageClient";

/** The signature image the receipts use now, for the finance team's preview. */
export async function GET() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "finance.manage")) return NextResponse.json({error: "forbidden"}, {status: 403});
    const id = (await getBillingConfig()).receipts.signatureFileId;
    if (!id) return NextResponse.json({error: "not_found"}, {status: 404});
    const meta = await getFileMeta(id).catch(() => null);
    const res = meta && await storageFetch(`/v1/files/${encodeURIComponent(id)}`).catch(() => null);
    if (!meta || !res?.ok || !res.body) return NextResponse.json({error: "not_found"}, {status: 404});
    return new Response(res.body, {
        headers: {"content-type": meta.mime, "cache-control": "private, no-store", "x-content-type-options": "nosniff"},
    });
}
