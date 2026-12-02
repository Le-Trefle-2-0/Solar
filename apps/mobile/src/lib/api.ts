import { authClient } from '@/lib/auth';
import { API_URL, SERVER_URL } from '@/lib/config';

/** A refusal or failure from the API, with the message it gave when there is one. */
export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly code?: string,
    /** The whole answer, for refusals that say more (when to retry…) */
    readonly data?: unknown,
  ) {
    super(message);
  }
}

// The API accepts short-lived tokens (15 min) that the web app issues for a session, like the
// website does. Renewed a little before they expire, or at once after a refusal.
const TOKEN_LIFETIME_MS = 12 * 60 * 1000;
let token: { value: string; at: number } | null = null;
let pending: Promise<string | null> | null = null;

/** The session cookie, as the auth client stores it. */
export async function sessionCookie(): Promise<string> {
  return (await authClient.getCookie()) ?? '';
}

async function fetchToken(): Promise<string | null> {
  const cookie = await sessionCookie();
  if (!cookie) return null;
  // "omit": the cookie is the one from the keychain, not iOS's shared cookie store
  const res = await fetch(`${SERVER_URL}/api/auth/token`, { headers: { Cookie: cookie }, credentials: 'omit' });
  if (!res.ok) return null;
  const data = (await res.json().catch(() => null)) as { token?: string } | null;
  return data?.token ?? null;
}

export async function getToken(force = false): Promise<string | null> {
  if (!force && token && Date.now() - token.at < TOKEN_LIFETIME_MS) return token.value;
  pending ??= fetchToken().finally(() => {
    pending = null;
  });
  const value = await pending;
  token = value ? { value, at: Date.now() } : null;
  return value;
}

/** Forgets the token (sign-out). */
export function clearToken() {
  token = null;
}

/** Calls the API as the signed-in volunteer and returns its JSON answer. */
export async function api<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const send = async (bearer: string | null) => {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (bearer) headers.Authorization = `Bearer ${bearer}`;
    if (init.body !== undefined) headers['Content-Type'] = 'application/json';
    return fetch(`${API_URL}${path}`, {
      method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
      headers,
      body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      credentials: 'omit',
    });
  };

  let res = await send(await getToken());
  // A token can be refused once it expired or the session changed: one retry with a new one
  if (res.status === 401) res = await send(await getToken(true));

  const text = await res.text();
  let data: unknown = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  if (!res.ok) {
    const body = (data ?? {}) as { error?: unknown; message?: unknown };
    const code = typeof body.error === 'string' ? body.error : undefined;
    const message = typeof body.message === 'string' ? body.message : code ?? (text.slice(0, 200) || `Erreur ${res.status}`);
    throw new ApiError(res.status, message, code, data);
  }
  return data as T;
}
