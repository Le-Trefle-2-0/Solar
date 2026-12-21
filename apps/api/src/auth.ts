import {createRemoteJWKSet, decodeProtectedHeader, JWTPayload, jwtVerify} from 'jose';
import {APP_URL, INTERNAL_AUTH_URL} from './env.js';
import {prisma} from './prisma.js';
import {getActor} from './lib/permissions.js';
import {isSessionActive, readSessionId} from './lib/sessions.js';
import {hashApiKey} from './lib/apiKeyHash.js';
import {mcpRouteAllowed, scopesOf, type McpRequest} from './lib/mcpAccess.js';

const JWKS = createRemoteJWKSet(new URL(`${INTERNAL_AUTH_URL}/api/auth/jwks`));
const normalizeUrl = (value: string) => value.replace(/\/$/, '');
const issuerCandidates = Array.from(
    new Set([APP_URL, INTERNAL_AUTH_URL].filter(Boolean).map(normalizeUrl))
);
const jwtIssuer = issuerCandidates.length === 1 ? issuerCandidates[0] : issuerCandidates;
const jwtAudience = jwtIssuer;

/** OAuth access tokens (AI clients through the MCP server) are typed so, the members' own JWTs are not */
const ACCESS_TOKEN_TYPE = 'at+jwt';
/** The MCP endpoint: the audience of those tokens (apps/web, lib/mcp/config.ts) */
export const MCP_RESOURCE = `${normalizeUrl(APP_URL)}/api/mcp`;
/** The website's OAuth server */
const MCP_ISSUER = `${normalizeUrl(APP_URL)}/api/auth`;

const bearerOf = (authHeader?: string) => authHeader?.replace(/^Bearer /, '') ?? '';

function tokenType(token: string): string | undefined {
    try {
        return decodeProtectedHeader(token).typ?.toLowerCase();
    } catch {
        return undefined;
    }
}

export async function verifyAuthorizationHeader(authHeader?: string): Promise<JWTPayload | null> {
    if (!authHeader) return null;
    const token = bearerOf(authHeader);
    // An MCP access token is never a member's session JWT, whatever else it says
    if (tokenType(token) === ACCESS_TOKEN_TYPE) return null;
    try {
        const {payload} = await jwtVerify(token, JWKS, {
            issuer: jwtIssuer,
            audience: jwtAudience,
        });
        return payload;
    } catch (e: any) {
        console.warn('[auth] JWT verification failed:', e.message);
        return null;
    }
}

/**
 * An AI client acting for a member with an MCP access token: signed by the website, issued for the
 * MCP endpoint, on a route and with a scope it opens (lib/mcpAccess), for a member who has not
 * taken the client's access back (its consent still exists). The member's id, or null.
 */
async function mcpUserId(req: McpRequest & {headers?: {authorization?: string}}): Promise<string | null> {
    const token = bearerOf(req.headers?.authorization);
    if (tokenType(token) !== ACCESS_TOKEN_TYPE) return null;
    let payload: JWTPayload;
    try {
        ({payload} = await jwtVerify(token, JWKS, {issuer: MCP_ISSUER, audience: MCP_RESOURCE, typ: ACCESS_TOKEN_TYPE}));
    } catch (e: any) {
        console.warn('[auth] MCP token refused:', e.message);
        return null;
    }
    const userId = typeof payload.sub === 'string' ? payload.sub : null;
    const clientId = typeof payload.azp === 'string' ? payload.azp : null;
    if (!userId || !clientId || !mcpRouteAllowed(req, scopesOf(payload.scope))) return null;
    const consent = await prisma.oauthConsent.findFirst({where: {userId, clientId}, select: {id: true}});
    return consent ? userId : null;
}

/**
 * The account still exists, is not banned and may act (see getActor): a JWT stays valid for a
 * while after a ban or a removal, so the account is checked on every request (#247, #249).
 */
async function activeAccount(userId: string | null | undefined): Promise<string | null> {
    if (!userId) return null;
    return (await getActor(userId)) ? userId : null;
}

/**
 * Validates authentication via JWT (Bearer) or API Key (token header).
 * Returns the userId if valid and the account active, or null otherwise.
 */
export async function authenticate(req: any): Promise<string | null> {
    // 1. Try JWT
    const jwt = await verifyAuthorizationHeader(req.headers.authorization);
    if (jwt) {
        const userId = typeof jwt.sub === 'string' ? jwt.sub : null;
        // The session the JWT came from must still be open (signed out, reset password: #276)
        if (!userId || !(await isSessionActive(readSessionId(jwt), userId))) return null;
        return activeAccount(userId);
    }

    // 2. An AI client's token (MCP), on the few routes it opens
    const mcpUser = await mcpUserId(req);
    if (mcpUser) return activeAccount(mcpUser);

    // 3. Try API Key (header only: query strings end up in logs and browser history)
    const token = (req.headers['token'] as string) || '';
    if (token) {
        const key = await prisma.apikey.findFirst({where: {key: hashApiKey(token)}});
        if (key && key.enabled !== false && (!key.expiresAt || key.expiresAt > new Date())) {
            return activeAccount(key.userId);
        }
    }

    return null;
}

/** The sign-in (session id) behind the request's JWT, when it carries one that is still open */
export async function sessionIdOf(req: any): Promise<string | null> {
    const jwt = await verifyAuthorizationHeader(req.headers?.authorization);
    const sid = jwt ? readSessionId(jwt) : null;
    const userId = typeof jwt?.sub === 'string' ? jwt.sub : null;
    return sid && userId && await isSessionActive(sid, userId) ? sid : null;
}
