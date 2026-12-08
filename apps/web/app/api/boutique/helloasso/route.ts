import {NextResponse} from "next/server";
import prisma from "@/lib/prisma";
import {notificationIntentIds} from "@/lib/shop";
import {confirmOrderPayment, reconcilePendingOrders} from "@/lib/shopServer";
import {confirmDonationPayment, reconcilePendingDonations} from "@/lib/billingServer";
import {readTextWithin} from "@/lib/security/bodyLimit";

/**
 * HelloAsso's notifications (Mon compte > Intégrations et API > Notifications). They are not
 * signed for an association and anyone can post here: the body only says which orders to look at,
 * and HelloAsso's API is asked whether each one was paid: shop orders and donations alike.
 */

let lastSweep = 0;
const SWEEP_EVERY_MS = 15_000;

export async function POST(req: Request) {
    let body: unknown = null;
    try {
        // Counted as it arrives: anyone can post here (lib/security/bodyLimit.ts)
        body = JSON.parse(await readTextWithin(req, 200_000));
    } catch {
        return NextResponse.json({ok: true});
    }

    try {
        const {intentIds, shopOrderIds, donationIds} = notificationIntentIds(body);
        const orders = await prisma.shopOrder.findMany({
            where: {
                status: "PENDING",
                OR: [{helloassoIntentId: {in: intentIds}}, {id: {in: shopOrderIds}}],
            },
            select: {id: true},
            take: 10,
        });
        for (const {id} of orders) await confirmOrderPayment(id);
        const donations = await prisma.donation.findMany({
            where: {
                status: "PENDING",
                source: "DIRECT",
                OR: [{helloassoIntentId: {in: intentIds}}, {id: {in: donationIds}}],
            },
            select: {id: true},
            take: 10,
        });
        for (const {id} of donations) await confirmDonationPayment(id);
        // Nothing recognised (a notification shaped otherwise): look at the recent unpaid ones,
        // at most every few seconds whatever is posted here
        if (!orders.length && !donations.length && Date.now() - lastSweep > SWEEP_EVERY_MS) {
            lastSweep = Date.now();
            await reconcilePendingOrders(2 * 60 * 60 * 1000, 10);
            await reconcilePendingDonations(2 * 60 * 60 * 1000, 10);
        }
    } catch (e) {
        console.error("[shop] notification not processed:", e instanceof Error ? e.message : e);
        // 500: HelloAsso tries again later
        return NextResponse.json({error: "retry"}, {status: 500});
    }
    // HelloAsso expects a 200, else it sends the notification again
    return NextResponse.json({ok: true});
}
