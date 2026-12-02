/**
 * Where the Solar services are. In production, each on its own address: the website (sign-in) at
 * letrefle.org, the API, the realtime and the voice services on their subdomains, as the EAS
 * environments set them too (EXPO_PUBLIC_SOLAR_*). A development build reaches the
 * developer's computer through its local network address, set in .env.local (see .env.example):
 * a phone cannot reach the computer's "localhost".
 */
const strip = (url: string) => url.trim().replace(/\/$/, '');

/** The web app: sign-in (better-auth) and the session's API token. */
export const SERVER_URL = strip(process.env.EXPO_PUBLIC_SOLAR_URL ?? 'https://letrefle.org');

/** The API (/v1/...). */
export const API_URL = strip(process.env.EXPO_PUBLIC_SOLAR_API_URL ?? 'https://api.letrefle.org');

/** The realtime service (Socket.IO). */
export const WS_URL = strip(process.env.EXPO_PUBLIC_SOLAR_WS_URL ?? 'https://ws.letrefle.org');

/** The voice service (calls, Socket.IO + WebRTC). Same as the website's NEXT_PUBLIC_VOICE_URL. */
export const VOICE_URL = strip(process.env.EXPO_PUBLIC_SOLAR_VOICE_URL ?? 'https://voice.letrefle.org');
