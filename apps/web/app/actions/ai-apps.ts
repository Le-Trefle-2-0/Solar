"use server";

import prisma from "@/lib/prisma";
import {getAccess} from "@/lib/userPermissions";

export interface ConnectedApp {
    id: string;
    name: string;
    site: string | null;
    scopes: string[];
    since: string;
}

function listOf(value: string | null): string[] {
    if (!value) return [];
    try {
        const parsed = JSON.parse(value);
        return Array.isArray(parsed) ? parsed.filter((s): s is string => typeof s === "string") : [];
    } catch {
        return value.split(" ").filter(Boolean);
    }
}

function hostOf(uri: string | null): string | null {
    try {
        return uri ? new URL(uri).host : null;
    } catch {
        return null;
    }
}

/** Settings › Sécurité: the AI clients (MCP) the member allowed */
export async function listConnectedApps(): Promise<ConnectedApp[] | {error: string}> {
    const access = await getAccess();
    if (!access) return {error: "Votre session a expiré : reconnectez-vous."};
    const consents = await prisma.oauthConsent.findMany({
        where: {userId: access.userId},
        orderBy: {updatedAt: "desc"},
        select: {id: true, scopes: true, createdAt: true, client: {select: {name: true, uri: true}}},
    });
    return consents.map(c => ({
        id: c.id,
        name: c.client.name || "Application sans nom",
        site: hostOf(c.client.uri),
        scopes: listOf(c.scopes),
        since: c.createdAt.toISOString(),
    }));
}

/**
 * Takes an AI client's access back at once: its consent goes (the MCP server and the API check it
 * on every request), and its refresh tokens are revoked, so it cannot come back without asking.
 */
export async function revokeConnectedApp(id: string): Promise<{success: true} | {error: string}> {
    const access = await getAccess();
    if (!access) return {error: "Votre session a expiré : reconnectez-vous."};
    const consent = await prisma.oauthConsent.findFirst({where: {id, userId: access.userId}, select: {clientId: true}});
    if (!consent) return {error: "Application introuvable."};
    const now = new Date();
    await prisma.$transaction([
        prisma.oauthConsent.deleteMany({where: {userId: access.userId, clientId: consent.clientId}}),
        prisma.oauthRefreshToken.updateMany({where: {userId: access.userId, clientId: consent.clientId, revoked: null}, data: {revoked: now}}),
        prisma.oauthAccessToken.updateMany({where: {userId: access.userId, clientId: consent.clientId, revoked: null}, data: {revoked: now}}),
    ]);
    return {success: true};
}
