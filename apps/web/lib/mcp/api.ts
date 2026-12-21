import {getApiBase} from "@/lib/api";

export class McpApiError extends Error {
    constructor(public status: number, message: string) {
        super(message);
    }
}

/** The API's French message, whatever shape its error took */
function messageOf(body: unknown, status: number): string {
    if (body && typeof body === "object") {
        const b = body as {message?: unknown; error?: unknown};
        if (typeof b.message === "string") return b.message;
        if (typeof b.error === "string") return b.error;
    }
    if (typeof body === "string" && body) return body;
    return status === 403 ? "Accès refusé." : `Erreur ${status}.`;
}

/**
 * A call to the API (apps/api) for the member, with their MCP access token: the API accepts it on
 * a few routes only, and applies the member's own rights there (apps/api/src/lib/mcpAccess.ts).
 */
export async function callApi<T = unknown>(token: string, method: "GET" | "POST", path: string, body?: unknown): Promise<T> {
    const res = await fetch(`${getApiBase()}${path}`, {
        method,
        cache: "no-store",
        headers: {
            Authorization: `Bearer ${token}`,
            ...(body !== undefined ? {"Content-Type": "application/json"} : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
    });
    const text = await res.text();
    let parsed: unknown = text;
    try {
        parsed = text ? JSON.parse(text) : null;
    } catch {
        // A plain-text answer (401, 403)
    }
    if (!res.ok) throw new McpApiError(res.status, messageOf(parsed, res.status));
    return parsed as T;
}
