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
    if (!user || user.lastLoginAt || user.accounts.some(a => a.providerId === "discord")) return {firstTime: false};
    return {firstTime: true, email: user.email, discord: !!process.env.DISCORD_CLIENT_ID && !!process.env.DISCORD_CLIENT_SECRET};
}

/**
 * Right after the first session was opened from the invitation: remembers, for an hour, that this
 * account is being welcomed with Discord (so the password can be removed once Discord is linked).
 */
export async function beginDiscordWelcomeAction(): Promise<{ok: boolean}> {
    const session = await auth.api.getSession({headers: await headers()});
    if (!session) return {ok: false};
    const userId = session.user.id;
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
 * with Discord only. Without Discord linked, nothing is removed.
 */
export async function finishDiscordWelcomeAction(): Promise<{linked: boolean}> {
    const session = await auth.api.getSession({headers: await headers()});
    if (!session) return {linked: false};
    const userId = session.user.id;
    const welcome = await prisma.verification.findFirst({
        where: {identifier: WELCOME(userId), expiresAt: {gt: new Date()}},
        select: {id: true},
    });
    const discord = await prisma.account.findFirst({where: {userId, providerId: "discord"}, select: {id: true}});
    if (!discord) return {linked: false};
    if (welcome) {
        await prisma.$transaction([
            prisma.account.deleteMany({where: {userId, providerId: "credential"}}),
            prisma.verification.delete({where: {id: welcome.id}}),
        ]);
    }
    return {linked: true};
}

