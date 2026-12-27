/** Texts written by the association (recruitments, products), made fit for a preview */

/** Markdown to plain text, on one line; without its headings, which would run into the sentence after them */
export function plainText(markdown: string): string {
    return markdown
        .replace(/```[\s\S]*?```/g, " ")
        .replace(/<[^>]+>/g, " ")
        .replace(/!\[[^\]]*]\([^)]*\)/g, " ")
        .replace(/\[([^\]]*)]\([^)]*\)/g, "$1")
        .replace(/^\s*#{1,6}\s.*$/gm, " ")
        .replace(/^\s*(>|[-*+]|\d+\.)\s+/gm, "")
        .replace(/(\*\*|__|\*|~~|`)/g, "")
        .replace(/\s+/g, " ")
        .trim();
}

/** Cut at a word, with an ellipsis */
export function shorten(text: string, max: number): string {
    const chars = [...text];
    if (chars.length <= max) return text;
    const cut = chars.slice(0, max - 1).join("");
    const space = cut.lastIndexOf(" ");
    return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s,;:.–-]+$/, "")}…`;
}

/** Discord reads Markdown, mentions and custom emojis in a card: a text from the database shows as it is written */
export function escapeDiscord(text: string): string {
    return text.replace(/([\\*_~`|[\]()<>#@])/g, "\\$1");
}
