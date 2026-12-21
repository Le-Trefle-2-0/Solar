/*
 * The MCP server (app/api/mcp) and its OAuth side (lib/auth.ts): no server-only import here, the
 * consent page shows the scopes too.
 */

/** The site's own address, as lib/auth.ts reads it */
const APP_URL = (process.env.BETTER_AUTH_URL || process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000").replace(/\/$/, "");

/** The MCP endpoint, and the audience of every token issued for it (the API checks it too) */
export const MCP_RESOURCE = `${APP_URL}/api/mcp`;

/** Where an AI client sends a member to sign in and allow it */
export const MCP_CONSENT_PAGE = "/oauth/consent";

/** Read what the member may see; act for them (register for a permanence, post a message) */
export const MCP_SCOPES = ["solar:read", "solar:write"] as const;
export type McpScope = typeof MCP_SCOPES[number];

/** What the consent page says of each scope a client asks for */
export const SCOPE_LABELS: Record<string, string> = {
    "openid": "Vous identifier",
    "profile": "Voir votre nom et votre pseudo",
    "email": "Voir votre adresse e-mail",
    "offline_access": "Rester connecté sans vous redemander (jusqu’à ce que vous retiriez l’accès)",
    "solar:read": "Consulter ce que vous voyez dans Solar : planning, chats bénévoles, statistiques, audience du site (jamais le contenu des écoutes)",
    "solar:write": "Agir en votre nom : vous inscrire ou désinscrire d’une permanence, écrire dans les chats bénévoles",
};
