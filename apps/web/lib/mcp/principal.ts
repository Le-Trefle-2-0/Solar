import type {JWTPayload} from "jose";
import prisma from "@/lib/prisma";
import {getAccessFor, type Access} from "@/lib/userPermissions";
import type {McpScope} from "./config";

/** The member an AI client acts for, as its access token and the database say right now */
export interface McpPrincipal {
    access: Access;
    clientId: string;
    scopes: Set<string>;
    /** The access token itself, which the API checks again (apps/api, lib/mcpAccess) */
    token: string;
}

/**
 * The member behind a verified MCP access token (signature, issuer, audience and expiry are
 * checked by requireMcpAuth), or null when the token may no longer be used: no member in it (a
 * client acting for itself), access taken back in the settings (the consent is gone), or an
 * account that may not act (banned, closed, documents missing: getAccessFor).
 */
export async function mcpPrincipal(claims: JWTPayload, token: string): Promise<McpPrincipal | null> {
    const userId = typeof claims.sub === "string" ? claims.sub : null;
    const clientId = typeof claims.azp === "string" ? claims.azp : typeof claims.client_id === "string" ? claims.client_id : null;
    if (!userId || !clientId) return null;
    const consent = await prisma.oauthConsent.findFirst({where: {userId, clientId}, select: {id: true}});
    if (!consent) return null;
    const access = await getAccessFor(userId);
    if (!access) return null;
    const scopes = new Set(typeof claims.scope === "string" ? claims.scope.split(" ").filter(Boolean) : []);
    return {access, clientId, scopes, token};
}

export const hasScope = (p: McpPrincipal, scope: McpScope) => p.scopes.has(scope);
