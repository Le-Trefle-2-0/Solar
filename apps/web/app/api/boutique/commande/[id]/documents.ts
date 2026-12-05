import {NextResponse} from "next/server";
import prisma from "@/lib/prisma";
import {sameToken} from "@/lib/shop";
import {invoicePdf, receiptPdf} from "@/lib/billingServer";
import {pdfResponse} from "@/lib/pdfResponse";

const notFound = () => NextResponse.json({error: "not_found"}, {status: 404});

/** An order's invoice or receipt, only with the order's secret. */
export async function orderDocument(req: Request, id: string, kind: "invoice" | "receipt") {
    const t = new URL(req.url).searchParams.get("t");
    if (!/^[a-z0-9]{10,40}$/.test(id) || !t) return notFound();
    const order = await prisma.shopOrder.findUnique({
        where: {id},
        select: {
            accessToken: true,
            invoices: {where: {kind: "INVOICE"}, select: {id: true}, take: 1},
            donation: {select: {receipts: {where: {cancelledAt: null}, select: {id: true}, take: 1}}},
        },
    });
    if (!order || !sameToken(order.accessToken, t)) return notFound();
    if (kind === "invoice") {
        const doc = order.invoices[0] && await invoicePdf(order.invoices[0].id);
        return doc ? pdfResponse(doc.pdf, `Facture ${doc.invoice.number}.pdf`) : notFound();
    }
    const receiptId = order.donation?.receipts[0]?.id;
    const doc = receiptId && await receiptPdf(receiptId);
    return doc ? pdfResponse(doc.pdf, `Reçu fiscal ${doc.receipt.number}.pdf`) : notFound();
}
