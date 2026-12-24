"use server";

import {createHelloAssoCheckoutIntent} from "@/lib/helloasso";
import {z} from "zod";
import {allowPublicAction, TOO_MANY_REQUESTS} from "@/lib/security/actionRateLimit";
import prisma from "@/lib/prisma";
import {companySchema} from "@/lib/company";

const donationSchema = z.object({
    amount: z.number().min(1, "Le montant doit être d'au moins 1€").max(100_000),
    isRecurring: z.boolean(),
    /** Given in the name of a company: its receipt is made out to it */
    company: companySchema.optional(),
});

export async function initiateDonation(data: z.input<typeof donationSchema>) {
    if (!await allowPublicAction("donation")) return {error: TOO_MANY_REQUESTS};
    const validated = donationSchema.safeParse(data);

    if (!validated.success) {
        return {error: validated.error.issues.find(i => i.path[0] === "company")?.message ?? "Données invalides"};
    }

    const {amount, isRecurring, company} = validated.data;
    const amountInCents = Math.round(amount * 100);

    const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    if (!process.env.NEXT_PUBLIC_APP_URL) {
        console.warn("NEXT_PUBLIC_APP_URL is not set, falling back to http://localhost:3000");
    }
    // HelloAsso requires HTTPS for all redirect URLs (backUrl, errorUrl, returnUrl)
    const baseUrl = appUrl.startsWith("http://") ? appUrl.replace("http://", "https://") : appUrl;

    // Recorded first: HelloAsso's answer about this checkout says whether it was paid, and who gave
    const donation = await prisma.donation.create({data: {
        amountCents: amountInCents, recurring: isRecurring, source: "DIRECT",
        ...(company ? {
            companyName: company.name, companyLegalForm: company.legalForm, companyNumber: company.number || null,
            address: company.address, postalCode: company.postalCode, city: company.city, country: company.country || null,
        } : {}),
    }});
    try {
        const intent = await createHelloAssoCheckoutIntent({
            totalAmount: amountInCents,
            itemName: isRecurring ? "Don mensuel Le Trefle 2.0" : "Don ponctuel Le Trefle 2.0",
            backUrl: `${baseUrl}/don`,
            errorUrl: `${baseUrl}/don?error=1`,
            returnUrl: `${baseUrl}/don/success?d=${donation.id}`,
            containsDonation: true,
            initialAmount: amountInCents,
            ...(company ? {payer: {companyName: company.name}} : {}),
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
