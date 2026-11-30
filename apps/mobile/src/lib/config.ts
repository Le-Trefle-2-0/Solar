/**
 * Where the Solar services are. In production one address serves them all (the reverse proxy routes
 * /v1 to the API and /socket.io to the realtime service). A development build reaches the
 * developer's computer through its local network address, set in .env.local (see .env.example):
 * a phone cannot reach the computer's "localhost".
 */
const strip = (url: string) => url.trim().replace(/\/$/, '');

/** The web app: sign-in (better-auth) and the session's API token. */
export const SERVER_URL = strip(process.env.EXPO_PUBLIC_SOLAR_URL ?? 'https://solar.letrefle.org');

/** The API (/v1/...). */
export const API_URL = strip(process.env.EXPO_PUBLIC_SOLAR_API_URL ?? SERVER_URL);

/** The realtime service (Socket.IO). */
export const WS_URL = strip(process.env.EXPO_PUBLIC_SOLAR_WS_URL ?? SERVER_URL);

/**
 * The voice service (calls, Socket.IO + WebRTC). Same as the website's NEXT_PUBLIC_VOICE_URL; the
 * production address is to be confirmed before a production build.
 */
export const VOICE_URL = strip(process.env.EXPO_PUBLIC_SOLAR_VOICE_URL ?? SERVER_URL);
