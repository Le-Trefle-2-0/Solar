import {NextResponse} from "next/server";
import {can, getAccess} from "@/lib/userPermissions";
import {receiptPdf} from "@/lib/billingServer";
import {pdfResponse} from "@/lib/pdfResponse";

type Ctx = {params: Promise<{id: string}>};

/** A tax receipt, for the finance team. */
export async function GET(_req: Request, {params}: Ctx) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "finance.manage")) return NextResponse.json({error: "forbidden"}, {status: 403});
    const {id} = await params;
    const doc = /^[a-z0-9]{10,40}$/.test(id) ? await receiptPdf(id) : null;
    if (!doc) return NextResponse.json({error: "not_found"}, {status: 404});
    return pdfResponse(doc.pdf, `Reçu fiscal ${doc.receipt.number}.pdf`, true);
}
