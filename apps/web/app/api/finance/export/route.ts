import {NextResponse} from "next/server";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {companyLines, type ReceiptContent} from "@/lib/billing";

/**
 * A year's tax receipts as a spreadsheet (CSV, Excel-friendly): what the annual declaration of
 * receipts issued and the accounts need. Cancelled receipts are listed as such.
 */
export async function GET(req: Request) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "finance.manage")) return NextResponse.json({error: "forbidden"}, {status: 403});
    const year = Number(new URL(req.url).searchParams.get("annee"));
    if (!Number.isInteger(year) || year < 2000 || year > 3000) return NextResponse.json({error: "bad_year"}, {status: 400});
    const receipts = await prisma.taxReceipt.findMany({where: {year}, orderBy: {sequence: "asc"}});
    const cell = (v: string | number) => {
        // One line per cell (a lone \r would start a row of its own), then neither formulas nor broken columns
        const s = String(v).replace(/[\r\n]+/g, " ");
        const safe = /^[=+\-@\t]/.test(s) ? `'${s}` : s;
        return /[;"]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
    };
    const rows = [["Numéro", "Date d'émission", "Date du don", "Donateur", "Entreprise", "Adresse", "Montant (€)", "État", "Motif d'annulation"]];
    let total = 0;
    for (const r of receipts) {
        const c = r.content as unknown as ReceiptContent;
        if (!r.cancelledAt) total += r.amountCents;
        rows.push([
            r.number,
            r.issuedAt.toLocaleDateString("fr-FR", {timeZone: "Europe/Paris"}),
            new Date(c.paidAt).toLocaleDateString("fr-FR", {timeZone: "Europe/Paris"}),
            r.donorName,
            companyLines(c.donor.company).join(", "),
            c.donor.addressLines.join(", "),
            (r.amountCents / 100).toFixed(2).replace(".", ","),
            r.cancelledAt ? "Annulé" : "Valide",
            r.cancelReason ?? "",
        ]);
    }
    rows.push([], ["Total des reçus valides", "", "", "", "", "", (total / 100).toFixed(2).replace(".", ","), "", ""]);
    const csv = "﻿" + rows.map(r => r.map(cell).join(";")).join("\r\n");
    return new Response(csv, {
        headers: {
            "content-type": "text/csv; charset=utf-8",
            "content-disposition": `attachment; filename="recus-fiscaux-${year}.csv"`,
            "cache-control": "private, no-store",
        },
    });
}
