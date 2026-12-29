import {apiFetch} from "@/lib/api";

/** What the API gives of a link's page (apps/api/src/lib/linkPreview.ts) */
export interface LinkPreview {
    url: string;
    site: string;
    title: string;
    description: string | null;
    image: string | null;
    imageWidth: number | null;
    imageHeight: number | null;
}

/** Several links in a message: only the first ones are previewed */
export const MAX_PREVIEWS = 3;
/** Pages of Solar itself: the API reads them signed out, and would only find the sign-in page */
const PRIVATE_PATH = /^\/(?:app|auth|api|oauth|settings)(?:\/|$)/;

/** The addresses of a message worth a preview: each once, without the punctuation that follows them */
export function previewableLinks(content: string, host: string): string[] {
    const found = new Set<string>();
    for (const [raw] of content.matchAll(/https?:\/\/[^\s<>]+/g)) {
        let text = raw.replace(/[.,;:!?'"»*_]+$/, "");
        // "(https://…)": the bracket is the sentence's, unless the address opened one
        while (text.endsWith(")") && text.split(")").length > text.split("(").length) text = text.slice(0, -1);
        let url: URL;
        try {
            url = new URL(text);
        } catch {
            continue;
        }
        // An address with an account or a port of its own
        if (/^https?:\/\/[^/]*[@:]/.test(url.href)) continue;
        if (url.host === host && PRIVATE_PATH.test(url.pathname)) continue;
        found.add(url.toString());
        if (found.size === MAX_PREVIEWS) break;
    }
    return [...found];
}

const known = new Map<string, Promise<LinkPreview | null>>();

/** The preview of a link, asked once per page load; null when there is none (or it could not be read) */
export function loadLinkPreview(url: string): Promise<LinkPreview | null> {
    let preview = known.get(url);
    if (!preview) {
        preview = apiFetch("/v1/link-preview", {method: "POST", body: JSON.stringify({url})})
            .then((res: {preview?: LinkPreview | null}) => res.preview ?? null)
            .catch(() => {
                // The API did not answer: asked again the next time the message shows
                known.delete(url);
                return null;
            });
        known.set(url, preview);
    }
    return preview;
}
