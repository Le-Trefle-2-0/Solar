import {auth} from "@/lib/auth";

/**
 * The MCP endpoint's metadata (RFC 9728), at /.well-known/oauth-protected-resource/api/mcp where a
 * 401 from /api/mcp points: written by the mcp plugin (lib/auth.ts), which answers it before any
 * route of /api/auth.
 */
export async function GET(request: Request) {
    const response = await auth.handler(request);
    response.headers.set("Access-Control-Allow-Origin", "*");
    return response;
}
