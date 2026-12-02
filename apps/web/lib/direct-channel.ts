/**
 * Direct messages between two members: their channel's id starts with DIRECT_PREFIX (same as
 * apps/api/src/lib/directMessages.ts). Safe to import in the browser.
 */
export const DIRECT_PREFIX = "dm-";

export const isDirectChannel = (channelId: string | null | undefined) => !!channelId && channelId.startsWith(DIRECT_PREFIX);

export const directPath = (channelId: string) => `/app/messages/${encodeURIComponent(channelId)}`;
