"use server";

import {randomBytes} from "crypto";
import {headers} from "next/headers";
import {z} from "zod";
import prisma from "@/lib/prisma";
import {auth} from "@/lib/auth";

/**
 * Welcoming an invited volunteer with Discord instead of a password: the association trains and
 * welcomes its volunteers on Discord, so their Solar account signs in with it.
 *
 * The invitation e-mail's link (a password reset link) is spent to open a first session, Discord
 * is linked to it, and the temporary password is then removed: the account has no password and
 * signs in with Discord. If they stop half-way, "Mot de passe oublié" still gives them one.
 */

const tokenSchema = z.string().min(8).max(256);
const WELCOME = (userId: string) => `discord-welcome:${userId}`;

/** A reset link that is a first invitation: valid, for an account never signed in nor linked to Discord. */
export async function invitationForTokenAction(token: string): Promise<{firstTime: boolean; email?: string; discord?: boolean}> {
    const parsed = tokenSchema.safeParse(token);
    if (!parsed.success) return {firstTime: false};
    const verification = await prisma.verification.findFirst({
        where: {identifier: `reset-password:${parsed.data}`, expiresAt: {gt: new Date()}},
        select: {value: true},
    });
    if (!verification) return {firstTime: false};
    const user = await prisma.user.findUnique({
        where: {id: verification.value},
        select: {email: true, lastLoginAt: true, accounts: {select: {providerId: true}}},
    });
    if (!user) return {firstTime: false};
    // The Invitations panel (Bénévoles page) tells a link never opened from one opened and left
    await prisma.volunteerInvitation.updateMany({where: {userId: verification.value, openedAt: null}, data: {openedAt: new Date()}})
        .catch(e => console.error("[invitation] opening not recorded:", e));
    if (user.lastLoginAt || user.accounts.some(a => a.providerId === "discord")) return {firstTime: false};
    return {firstTime: true, email: user.email, discord: !!process.env.DISCORD_CLIENT_ID && !!process.env.DISCORD_CLIENT_SECRET};
}

/** How recent the invitation's first password and session must be to start a welcome with Discord */
const WELCOME_WINDOW_MS = 5 * 60 * 1000;

/**
 * Right after the first session was opened from the invitation: remembers, for an hour, that this
 * account is being welcomed with Discord (so the temporary password can be removed afterwards).
 * Only for the welcome itself: a session and a password both a few minutes old (set from the
 * invitation's link an instant ago), and no Discord yet. Any other session (an old one, a stolen
 * one) cannot have an account's password removed through it.
 */
export async function beginDiscordWelcomeAction(): Promise<{ok: boolean}> {
    const session = await auth.api.getSession({headers: await headers()});
    if (!session) return {ok: false};
    const userId = session.user.id;
    const since = new Date(Date.now() - WELCOME_WINDOW_MS);
    if (new Date(session.session.createdAt) < since) return {ok: false};
    const accounts = await prisma.account.findMany({where: {userId}, select: {providerId: true, updatedAt: true}});
    const credential = accounts.find(a => a.providerId === "credential");
    if (!credential || credential.updatedAt < since || accounts.some(a => a.providerId === "discord")) return {ok: false};
    await prisma.verification.deleteMany({where: {identifier: WELCOME(userId)}});
    await prisma.verification.create({
        data: {
            id: randomBytes(16).toString("hex"),
            identifier: WELCOME(userId),
            value: userId,
            expiresAt: new Date(Date.now() + 3600_000),
            createdAt: new Date(),
            updatedAt: new Date(),
        },
    });
    return {ok: true};
}

/**
 * Back from Discord: once it is linked, the temporary password goes, and the account signs in
 * with Discord only. If Discord did not come (cancelled, refused, already linked elsewhere), the
 * temporary password goes too: nobody knows it, and an account that seems to have a password is
 * asked for it to turn two-factor authentication on, or to change it. Without one, Paramètres
 * offers to choose a first password (the session stays open), and « Mot de passe oublié » too.
 */
export async function finishDiscordWelcomeAction(): Promise<{linked: boolean; signedIn: boolean}> {
    const session = await auth.api.getSession({headers: await headers()});
    if (!session) return {linked: false, signedIn: false};
    const userId = session.user.id;
    const welcome = await prisma.verification.findFirst({
        where: {identifier: WELCOME(userId), expiresAt: {gt: new Date()}},
        select: {id: true, createdAt: true},
    });
    const discord = await prisma.account.findFirst({where: {userId, providerId: "discord"}, select: {id: true}});
    if (welcome) {
        // Only the password of the welcome, set from the invitation's link just before it began:
        // never one chosen since
        await prisma.account.deleteMany({where: {userId, providerId: "credential", updatedAt: {lte: welcome.createdAt ?? new Date(0)}}});
        if (discord) await prisma.verification.delete({where: {id: welcome.id}});
    }
    return {linked: !!discord, signedIn: true};
}
