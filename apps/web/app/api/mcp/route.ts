import {requireMcpAuth} from "@better-auth/mcp";
import {createMcpHandler} from "@modelcontextprotocol/server";
import {auth} from "@/lib/auth";
import {MCP_RESOURCE} from "@/lib/mcp/config";
import {mcpPrincipal} from "@/lib/mcp/principal";
import {buildMcpServer} from "@/lib/mcp/tools";

export const dynamic = "force-dynamic";

/**
 * Solar's MCP server, for AI clients acting for a member (Claude, ChatGPT…): POST only, each
 * request on its own (no session). The access token must be one the OAuth server issued for this
 * endpoint (requireMcpAuth: signature, issuer, audience, expiry, solar:read), still allowed by the
 * member, whose account may act (mcpPrincipal). Unauthenticated requests get the 401 that starts
 * the client's sign-in (WWW-Authenticate pointing to /.well-known/oauth-protected-resource/api/mcp).
 */
export const POST = requireMcpAuth(auth, async (request, claims) => {
    const token = request.headers.get("authorization")?.replace(/^(Bearer|DPoP)\s+/i, "") ?? "";
    const principal = await mcpPrincipal(claims, token);
    if (!principal) {
        return Response.json(
            {jsonrpc: "2.0", id: null, error: {code: -32001, message: "Accès retiré ou compte inactif : reconnectez l'application à Solar."}},
            {status: 401, headers: {"WWW-Authenticate": `Bearer error="invalid_token", resource_metadata="${new URL(MCP_RESOURCE).origin}/.well-known/oauth-protected-resource/api/mcp"`}},
        );
    }
    // A handler of its own: its tools act for this member only
    return createMcpHandler(() => buildMcpServer(principal)).fetch(request, {
        authInfo: {token, clientId: principal.clientId, scopes: [...principal.scopes], resource: new URL(MCP_RESOURCE)},
    });
}, {resource: MCP_RESOURCE, requiredScopes: ["solar:read"]});
