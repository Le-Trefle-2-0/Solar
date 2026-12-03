/**
 * Mentions in messages: "<@userId>" in the stored text (written on the website), shown as "@Name".
 * Same format as apps/web/lib/mentions.ts and apps/api/src/lib/mentions.ts.
 */
const MENTION_RE = /<@([A-Za-z0-9_-]{1,128})>/g;
/** Channel mentions ("<#channelId>", apps/web/lib/channel-mentions.ts): shown as "#Name" text here */
const CHANNEL_RE = /<#([A-Za-z0-9_-]{1,128})>/g;
const SHARED_CHANNELS: Record<string, string> = { '1': 'Discussion BE libre', benevoles: 'Chat bénévoles' };
const channelsToText = (content: string) => content.replace(CHANNEL_RE, (_, id: string) => `#${SHARED_CHANNELS[id] ?? 'salon'}`);

export type MentionSegment = { text: string; mentionId?: string };

/** The text cut around its mentions, each as "@Name" (unknown members: "@membre"). */
export function mentionSegments(raw: string, names: ReadonlyMap<string, string>): MentionSegment[] {
  const content = channelsToText(raw);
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
  return channelsToText(content).replace(MENTION_RE, (_, id: string) => `@${names.get(id) ?? 'membre'}`);
}
