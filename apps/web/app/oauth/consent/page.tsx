import {headers} from "next/headers";
import {redirect} from "next/navigation";
import {verifyOAuthQueryParams} from "@better-auth/oauth-provider";
import {auth} from "@/lib/auth";
import {getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {MCP_CONSENT_PAGE, SCOPE_LABELS} from "@/lib/mcp/config";
import {ConsentView, ConsentMessage} from "./view";

export const metadata = constructMetadata({share: "connexion", title: "Autoriser une application", noIndex: true, brand: "solar"});
export const dynamic = "force-dynamic";

type Search = Record<string, string | string[] | undefined>;

/** The OAuth provider's endpoint used here (the plugin list of lib/auth.ts is untyped) */
const oauthApi = auth.api as unknown as {
    getOAuthClientPublic: (input: {query: {client_id: string}; headers: Headers}) => Promise<{client_name?: string; client_uri?: string} | null>;
};

/** The query as the OAuth server signed it, in its order */
function queryOf(search: Search): string {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(search)) {
        for (const v of Array.isArray(value) ? value : value === undefined ? [] : [value]) params.append(key, v);
    }
    return params.toString();
}

/**
 * Where an AI client (MCP, lib/auth.ts) sends a member: signed out, to the usual sign-in page
 * (password, passkey, Discord, two-factor code), which brings them back here; signed in, the
 * client's name and what it asks for, to allow or refuse. The query is the OAuth server's, signed:
 * checked before anything is shown.
 */
export default async function ConsentPage({searchParams}: {searchParams: Promise<Search>}) {
    const search = await searchParams;
    const query = queryOf(search);
    const session = await auth.api.getSession({headers: await headers()});
    if (!session) redirect(`/auth/sign-in?callbackURL=${encodeURIComponent(`${MCP_CONSENT_PAGE}?${query}`)}`);

    const context = await auth.$context;
    const clientId = typeof search.client_id === "string" ? search.client_id : null;
    if (!clientId || !await verifyOAuthQueryParams(query, context.secret)) {
        return <ConsentMessage title="Demande expirée"
                               text="Cette demande d’accès n’est plus valable. Relancez la connexion à Solar depuis votre application."/>;
    }
    // Same rule as the site: a banned or closed account, or one whose documents are missing, gives no access
    if (!await getAccess()) {
        return <ConsentMessage title="Accès impossible"
                               text="Votre compte ne peut pas être utilisé par une application pour le moment."/>;
    }

    const client = await oauthApi.getOAuthClientPublic({query: {client_id: clientId}, headers: await headers()}).catch(() => null);
    if (!client) {
        return <ConsentMessage title="Application inconnue"
                               text="Cette application n’est pas (ou plus) enregistrée. Relancez la connexion depuis votre application."/>;
    }
    const scopes = (typeof search.scope === "string" ? search.scope : "").split(" ").filter(Boolean);
    let site: string | null = null;
    try {
        site = client.client_uri ? new URL(client.client_uri).host : null;
    } catch {
        site = null;
    }

    return (
        <ConsentView
            // Names the application chose for itself: shown as text, never trusted
            clientName={client.client_name || "Application sans nom"}
            clientSite={site}
            account={session.user.email}
            scopes={scopes.map(s => ({id: s, label: SCOPE_LABELS[s] ?? s}))}
        />
    );
}
