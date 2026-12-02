/**
 * Mentions in messages: "<@userId>" in the stored text (written on the website), shown as "@Name".
 * Same format as apps/web/lib/mentions.ts and apps/api/src/lib/mentions.ts.
 */
const MENTION_RE = /<@([A-Za-z0-9_-]{1,128})>/g;

export type MentionSegment = { text: string; mentionId?: string };

/** The text cut around its mentions, each as "@Name" (unknown members: "@membre"). */
export function mentionSegments(content: string, names: ReadonlyMap<string, string>): MentionSegment[] {
  const segments: MentionSegment[] = [];
  let last = 0;
  for (const m of content.matchAll(MENTION_RE)) {
    if (m.index > last) segments.push({ text: content.slice(last, m.index) });
    segments.push({ text: `@${names.get(m[1]) ?? 'membre'}`, mentionId: m[1] });
    last = m.index + m[0].length;
  }
  if (last < content.length) segments.push({ text: content.slice(last) });
  return segments;
}

/** "<@id>" as "@Name", for previews, quotes and screen readers. */
export function mentionsToText(content: string, names: ReadonlyMap<string, string>): string {
  return content.replace(MENTION_RE, (_, id: string) => `@${names.get(id) ?? 'membre'}`);
}
