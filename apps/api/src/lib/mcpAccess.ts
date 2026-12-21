import {PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID} from './channelAccess.js';

/*
 * AI clients acting for a member through Solar's MCP server (apps/web, app/api/mcp) call a few
 * routes here with the member's MCP access token: a JWT the website's OAuth server signed with
 * the same keys as the members' own, but bound to the MCP endpoint (its audience), typed at+jwt,
 * and limited by its scopes. Such a token opens these routes only, for the member's own account:
 * never an écoute, a direct conversation or a permanence's chat, never someone else's planning.
 */

export type McpScope = 'solar:read' | 'solar:write';

/** What authenticate() needs of a Fastify request */
export interface McpRequest {
    method: string;
    routeOptions?: {url?: string};
    params?: unknown;
    body?: unknown;
}

/** The volunteers' chats every member shares: the only channels MCP tokens read or write in */
export const MCP_CHANNELS: ReadonlySet<string> = new Set([PUBLIC_CHANNEL_ID, VOLUNTEERS_CHANNEL_ID]);

const field = (value: unknown, key: string): unknown =>
    value && typeof value === 'object' ? (value as Record<string, unknown>)[key] : undefined;

/** A planning change for the member themselves: no one else named, no manager's override */
const forSelf = (req: McpRequest) =>
    field(req.body, 'userId') === undefined && field(req.body, 'adminBypass') === undefined && field(req.body, 'confirmOverCap') === undefined;

interface McpRule {
    method: 'GET' | 'POST';
    url: string;
    scope: McpScope;
    allow?: (req: McpRequest) => boolean;
}

export const MCP_RULES: readonly McpRule[] = [
    {method: 'GET', url: '/v1/events', scope: 'solar:read'},
    {method: 'GET', url: '/v1/events/registrations/mine', scope: 'solar:read'},
    {method: 'GET', url: '/v1/events/:id', scope: 'solar:read'},
    {method: 'POST', url: '/v1/events/:id/register', scope: 'solar:write', allow: forSelf},
    {method: 'POST', url: '/v1/events/:id/unregister', scope: 'solar:write', allow: forSelf},
    {method: 'GET', url: '/v1/channels/shared', scope: 'solar:read'},
    {method: 'GET', url: '/v1/messages/:channelId', scope: 'solar:read', allow: req => MCP_CHANNELS.has(String(field(req.params, 'channelId')))},
    {method: 'POST', url: '/v1/messages', scope: 'solar:write', allow: req => MCP_CHANNELS.has(String(field(req.body, 'channelId')))},
    // Counts only (management.view_stats is checked by the route itself)
    {method: 'GET', url: '/v1/admin/stats', scope: 'solar:read'},
];

/** Whether an MCP token with these scopes may make this request */
export function mcpRouteAllowed(req: McpRequest, scopes: ReadonlySet<string>): boolean {
    const url = req.routeOptions?.url;
    const rule = MCP_RULES.find(r => r.method === req.method.toUpperCase() && r.url === url);
    if (!rule || !scopes.has(rule.scope)) return false;
    return rule.allow ? rule.allow(req) : true;
}

/** The scopes of a token's `scope` claim */
export const scopesOf = (claim: unknown): Set<string> =>
    new Set(typeof claim === 'string' ? claim.split(' ').filter(Boolean) : []);
