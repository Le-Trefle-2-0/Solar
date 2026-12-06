import {NextResponse} from "next/server";
import {can, getAccess} from "@/lib/userPermissions";
import {specimenPdf} from "@/lib/billingServer";
import {pdfResponse} from "@/lib/pdfResponse";

/**
 * A specimen invoice or receipt for the finance team, from the configuration as it is being
 * edited (the body's "config"), to see the layout before saving or issuing anything.
 */
export async function POST(req: Request) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "finance.manage")) return NextResponse.json({error: "forbidden"}, {status: 403});
    const body = await req.json().catch(() => null) as {kind?: unknown; config?: unknown} | null;
    const kind = body?.kind;
    if (kind !== "invoice" && kind !== "receipt") return NextResponse.json({error: "bad_request"}, {status: 400});
    const pdf = await specimenPdf(kind, body?.config);
    return pdfResponse(pdf, kind === "invoice" ? "Spécimen de facture.pdf" : "Spécimen de reçu fiscal.pdf", true);
}
