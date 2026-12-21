import {oauthProviderOpenIdConfigMetadata} from "@better-auth/oauth-provider";
import {auth} from "@/lib/auth";

/** OpenID Connect discovery at the site's root, for clients that look there (see oauth-authorization-server) */
// The plugin list of lib/auth.ts is untyped: the provider's endpoints are there all the same
export const GET = oauthProviderOpenIdConfigMetadata(auth as unknown as Parameters<typeof oauthProviderOpenIdConfigMetadata>[0], {headers: {"Access-Control-Allow-Origin": "*"}});
