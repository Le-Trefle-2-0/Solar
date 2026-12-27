/**
 * Where the Solar services are. In production, each on its own address: the website (sign-in) at
 * letrefle.org, the API, the realtime and the voice services on their subdomains, as the EAS
 * environments set them too (EXPO_PUBLIC_SOLAR_*). A development build reaches the
 * developer's computer through its local network address, set in .env.local (see .env.example):
 * a phone cannot reach the computer's "localhost".
 */
import * as SecureStore from 'expo-secure-store';

const strip = (url: string) => url.trim().replace(/\/$/, '');

/**
 * The review demo (scripts/deploy/demo.sh): a second Solar with made-up data, for App Store
 * reviewers. Its accounts end with @demo.letrefle.org; signing in with one switches the app to it
 * (lib/server-switch.ts), and the choice is read here, before anything else, at each start.
 */
export const DEMO_DOMAIN = 'demo.letrefle.org';
export const SERVER_CHOICE_KEY = 'solar.server';
export const isDemoEmail = (email: string) => email.trim().toLowerCase().endsWith(`@${DEMO_DOMAIN}`);

function storedChoice(): string | null {
  try {
    return SecureStore.getItem(SERVER_CHOICE_KEY);
  } catch {
    return null;
  }
}

/** Whether this start of the app talks to the review demo */
export const IS_DEMO = storedChoice() === 'demo';

/** The web app: sign-in (better-auth) and the session's API token. */
export const SERVER_URL = IS_DEMO
  ? strip(process.env.EXPO_PUBLIC_SOLAR_DEMO_URL ?? `https://${DEMO_DOMAIN}`)
  : strip(process.env.EXPO_PUBLIC_SOLAR_URL ?? 'https://letrefle.org');

/** The API (/v1/...). */
export const API_URL = IS_DEMO
  ? strip(process.env.EXPO_PUBLIC_SOLAR_DEMO_API_URL ?? `https://api.${DEMO_DOMAIN}`)
  : strip(process.env.EXPO_PUBLIC_SOLAR_API_URL ?? 'https://api.letrefle.org');

/** The realtime service (Socket.IO). */
export const WS_URL = IS_DEMO
  ? strip(process.env.EXPO_PUBLIC_SOLAR_DEMO_WS_URL ?? `https://ws.${DEMO_DOMAIN}`)
  : strip(process.env.EXPO_PUBLIC_SOLAR_WS_URL ?? 'https://ws.letrefle.org');

/** The voice service (calls, Socket.IO + WebRTC). Same as the website's NEXT_PUBLIC_VOICE_URL. */
export const VOICE_URL = IS_DEMO
  ? strip(process.env.EXPO_PUBLIC_SOLAR_DEMO_VOICE_URL ?? `https://voice.${DEMO_DOMAIN}`)
  : strip(process.env.EXPO_PUBLIC_SOLAR_VOICE_URL ?? 'https://voice.letrefle.org');
