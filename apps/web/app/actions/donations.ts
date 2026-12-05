"use server";

import {createHelloAssoCheckoutIntent} from "@/lib/helloasso";
import {z} from "zod";
import {allowPublicAction, TOO_MANY_REQUESTS} from "@/lib/security/actionRateLimit";
import prisma from "@/lib/prisma";

const donationSchema = z.object({
    amount: z.number().min(1, "Le montant doit être d'au moins 1€").max(100_000),
    isRecurring: z.boolean(),
});

export async function initiateDonation(data: z.infer<typeof donationSchema>) {
    if (!await allowPublicAction("donation")) return {error: TOO_MANY_REQUESTS};
    const validated = donationSchema.safeParse(data);

    if (!validated.success) {
        return {error: "Données invalides"};
    }

    const {amount, isRecurring} = validated.data;
    const amountInCents = Math.round(amount * 100);

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    if (!process.env.NEXT_PUBLIC_APP_URL) {
        console.warn("NEXT_PUBLIC_APP_URL is not set, falling back to http://localhost:3000");
    }
    // HelloAsso requires HTTPS for all redirect URLs (backUrl, errorUrl, returnUrl)
    const baseUrl = appUrl.startsWith("http://") ? appUrl.replace("http://", "https://") : appUrl;

    // Recorded first: HelloAsso's answer about this checkout says whether it was paid, and who gave
    const donation = await prisma.donation.create({data: {amountCents: amountInCents, recurring: isRecurring, source: "DIRECT"}});
    try {
        const intent = await createHelloAssoCheckoutIntent({
            totalAmount: amountInCents,
            itemName: isRecurring ? "Don mensuel Le Trefle 2.0" : "Don ponctuel Le Trefle 2.0",
            backUrl: `${baseUrl}/don`,
            errorUrl: `${baseUrl}/don?error=1`,
            returnUrl: `${baseUrl}/don/success?d=${donation.id}`,
            containsDonation: true,
            initialAmount: amountInCents,
            metadata: {
                donationId: donation.id,
                isRecurring: String(isRecurring),
                amount: String(amount)
            }
        });
        await prisma.donation.update({where: {id: donation.id}, data: {helloassoIntentId: intent.id}});

        return {redirectUrl: intent.redirectUrl};
    } catch (error: any) {
        console.error("Failed to initiate donation:", error);
        await prisma.donation.update({where: {id: donation.id}, data: {status: "CANCELLED"}}).catch(() => {});
        // Technical details stay in the server logs (#275)
        return {error: "Une erreur est survenue lors de l'initialisation du don."};
    }
}
