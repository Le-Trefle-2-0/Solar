import {oauthProviderAuthServerMetadata} from "@better-auth/oauth-provider";
import {auth} from "@/lib/auth";

/**
 * The OAuth server's metadata (RFC 8414) at the site's root, where MCP clients look for it: the
 * issuer being /api/auth, at /.well-known/oauth-authorization-server/api/auth (and without the
 * path, for older clients). Public, as at /api/auth/.well-known/…
 */
// The plugin list of lib/auth.ts is untyped: the provider's endpoints are there all the same
export const GET = oauthProviderAuthServerMetadata(auth as unknown as Parameters<typeof oauthProviderAuthServerMetadata>[0], {headers: {"Access-Control-Allow-Origin": "*"}});
