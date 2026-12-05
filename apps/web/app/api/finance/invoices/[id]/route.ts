import {NextResponse} from "next/server";
import {can, getAccess} from "@/lib/userPermissions";
import {invoicePdf} from "@/lib/billingServer";
import {pdfResponse} from "@/lib/pdfResponse";

type Ctx = {params: Promise<{id: string}>};

/** An invoice or credit note, for the finance and shop teams. */
export async function GET(_req: Request, {params}: Ctx) {
    const access = await getAccess();
    if (!access || !(can(access.permissions, "finance.manage") || can(access.permissions, "shop.manage"))) {
        return NextResponse.json({error: "forbidden"}, {status: 403});
    }
    const {id} = await params;
    const doc = /^[a-z0-9]{10,40}$/.test(id) ? await invoicePdf(id) : null;
    if (!doc) return NextResponse.json({error: "not_found"}, {status: 404});
    return pdfResponse(doc.pdf, `${doc.invoice.kind === "CREDIT_NOTE" ? "Avoir" : "Facture"} ${doc.invoice.number}.pdf`, true);
}
