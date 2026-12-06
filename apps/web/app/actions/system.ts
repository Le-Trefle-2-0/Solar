"use server";

import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {getResendClient} from "@/lib/resend";
import {renderEmailTemplate} from "@/lib/email-template";
import {FROM} from "@/lib/billingServer";
import {PERMISSION_METADATA} from "@/lib/permissions";

async function requireSystem() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "system.debug")) throw new Error("forbidden");
    return access;
}

/** An e-mail to the administrator's own address, to check that sending works from this server. */
export async function sendTestEmail(): Promise<{ok: true; to: string} | {error: string}> {
    const access = await requireSystem();
    const user = await prisma.user.findUnique({where: {id: access.userId}, select: {email: true}});
    if (!user?.email) return {error: "Votre compte n'a pas d'adresse e-mail."};
    try {
        const sentAt = new Date().toLocaleString("fr-FR", {timeZone: "Europe/Paris"});
        const {html} = renderEmailTemplate({
            title: "E-mail de test",
            content: `<p>Cet e-mail a été envoyé depuis Administration › Système le ${sentAt}.</p><p>S'il vous parvient, l'envoi d'e-mails fonctionne.</p>`,
        });
        const {error} = await getResendClient().emails.send({from: FROM, to: user.email, subject: "E-mail de test — Solar", html});
        if (error) return {error: `Refusé par Resend : ${error.message}`};
        return {ok: true, to: user.email};
    } catch (e) {
        return {error: e instanceof Error ? e.message : "Envoi impossible"};
    }
}

/** What the administrator's session holds: roles, permissions as they apply, and why */
export async function myAccess() {
    const access = await requireSystem();
    return {
        roles: access.roles,
        isOwner: access.isOwner,
        needsTwoFactor: access.needsTwoFactor,
        permissions: access.permissions.map(p => ({id: p, label: PERMISSION_METADATA[p]?.label ?? p})),
    };
}
