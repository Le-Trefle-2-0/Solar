"use server";

import prisma from "@/lib/prisma";
import {z} from "zod";
import {revalidatePath} from "next/cache";
import {allowPublicAction, TOO_MANY_REQUESTS} from "@/lib/security/actionRateLimit";
import {isValidUnsubscribe} from "@/lib/security/unsubscribeToken";
import {confirmedEmail, confirmLinkParams} from "@/lib/security/newsletterConfirm";
import {getResendClient} from "@/lib/resend";
import {renderEmailTemplate} from "@/lib/email-template";

const APP_URL = (process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");
const emailSchema = z.string().trim().toLowerCase().email().max(254);

/**
 * Public sign-up: a link to confirm is sent to the address, which is added only once the link is
 * followed (lib/security/newsletterConfirm.ts). The answer is the same whether the address was
 * already subscribed or not.
 */
export async function subscribeToNewsletter(email: string) {
    if (!await allowPublicAction("newsletter")) return {success: false, error: TOO_MANY_REQUESTS};
    const parsed = emailSchema.safeParse(email);
    if (!parsed.success) return {success: false, error: "Adresse e-mail invalide"};
    const address = parsed.data;

    try {
        const already = await prisma.newsletterSubscriber.findUnique({where: {email: address}, select: {id: true}});
        if (already) return {success: true};

        const {e, x, s} = confirmLinkParams(address);
        const link = `${APP_URL}/newsletters/confirm?e=${e}&x=${x}&s=${encodeURIComponent(s)}`;
        const {html} = renderEmailTemplate({
            title: "Confirmez votre inscription",
            content: `
                <p>Pour recevoir la newsletter du Trèfle 2.0, confirmez votre inscription :</p>
                <p><a href="${link}" style="color: #8cc088;">Confirmer mon inscription</a></p>
                <p>Ce lien est valable 7 jours. Si vous n'avez rien demandé, ignorez cet e-mail : vous ne serez pas inscrit·e.</p>
            `,
            footer: "Cet e-mail a été envoyé à la suite d'une inscription à la newsletter sur letrefle.org.",
        });
        const {error} = await getResendClient().emails.send({
            from: "Le Trèfle 2.0 <newsletter@solar.letrefle.org>",
            to: address,
            subject: "Confirmez votre inscription à la newsletter",
            html,
        });
        if (error) {
            console.error("[newsletter] confirmation not sent:", error);
            return {success: false, error: "L'e-mail de confirmation n'a pas pu être envoyé. Réessayez plus tard."};
        }
        return {success: true};
    } catch (error) {
        console.error("Newsletter subscription error:", error);
        return {success: false, error: "Une erreur est survenue lors de l'inscription"};
    }
}

/** Following the link of the confirmation e-mail */
export async function confirmNewsletterSubscription(e: string, x: string, s: string) {
    const email = confirmedEmail(e, x, s);
    if (!email || !emailSchema.safeParse(email).success) {
        return {success: false, error: "Ce lien de confirmation n'est pas valide ou a expiré. Inscrivez-vous de nouveau depuis le site."};
    }
    try {
        await prisma.newsletterSubscriber.upsert({where: {email}, update: {}, create: {email}});
        revalidatePath("/");
        return {success: true};
    } catch (error) {
        console.error("Newsletter confirmation error:", error);
        return {success: false, error: "Une erreur est survenue lors de l'inscription"};
    }
}

// No unsubscription by e-mail address: anyone could unsubscribe anyone (#223). The links of the
// newsletters carry the recipient's id and its signature (#264); the address is never returned.

export async function unsubscribeById(id: string, signature: string) {
    if (!isValidUnsubscribe(id, signature)) {
        return {success: false, error: "Ce lien de désinscription n'est pas valide. Utilisez le lien du dernier e-mail reçu."};
    }

    try {
        const removed = await prisma.newsletterSubscriber.deleteMany({where: {id}});
        if (removed.count === 0) {
            await prisma.user.updateMany({where: {id}, data: {newsletterSubscription: false}});
        }
        revalidatePath("/");
        return {success: true};
    } catch (error) {
        console.error("Newsletter unsubscription by ID error:", error);
        return {success: false, error: "Une erreur est survenue lors de la désinscription"};
    }
}
