import { Directory, File, Paths, UploadType } from 'expo-file-system';

import { ApiError, sessionCookie } from '@/lib/api';
import { SERVER_URL } from '@/lib/config';

/**
 * The website's routes for the app (apps/web/app/api/mobile/…, /api/files): they take the session
 * cookie, as /api/auth does. Unlike the API, they answer when the API refuses the account for
 * its documents, which is when the administrative file must be sent.
 */
const CLIENT_HEADER = { 'X-Solar-Client': 'mobile' };

async function headers(json: boolean): Promise<Record<string, string>> {
  return {
    Accept: 'application/json',
    Cookie: await sessionCookie(),
    ...CLIENT_HEADER,
    ...(json ? { 'Content-Type': 'application/json' } : {}),
  };
}

/** Calls one of the website's routes as the signed-in volunteer and returns its JSON answer. */
export async function web<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const json = init.body !== undefined;
  const res = await fetch(`${SERVER_URL}${path}`, {
    method: init.method ?? (json ? 'POST' : 'GET'),
    headers: await headers(json),
    body: json ? JSON.stringify(init.body) : undefined,
    credentials: 'omit',
  });
  const data = (await res.json().catch(() => null)) as { error?: unknown } | null;
  if (!res.ok) {
    const code = typeof data?.error === 'string' ? data.error : undefined;
    // The server actions' own messages are written for people; codes are not
    const message = code && /\s/.test(code) ? code : res.status === 401 ? 'Votre session a expiré : reconnectez-vous.' : 'Solar n’a pas pu répondre. Réessayez.';
    throw new ApiError(res.status, message, code, data);
  }
  return data as T;
}

/** The folder of documents handled on this phone: emptied once they are sent or seen. */
export function documentsFolder(): Directory {
  const folder = new Directory(Paths.cache, 'solar-documents');
  if (!folder.exists) folder.create({ intermediates: true });
  return folder;
}

/** Deletes every document file this app wrote (scans, PDFs, downloads). */
export function clearDocumentsFolder() {
  try {
    const folder = new Directory(Paths.cache, 'solar-documents');
    if (folder.exists) folder.delete();
  } catch {
    // Already gone
  }
}

/** Uploads a document (PDF) to Solar's storage, recorded as this volunteer's; its id. */
export async function uploadDocument(file: File, mimeType = 'application/pdf'): Promise<string> {
  const result = await file.upload(`${SERVER_URL}/api/files`, {
    httpMethod: 'POST',
    uploadType: UploadType.MULTIPART,
    fieldName: 'file',
    mimeType,
    headers: { Cookie: await sessionCookie(), ...CLIENT_HEADER },
  });
  let body: { id?: string; error?: string } | null = null;
  try {
    body = JSON.parse(result.body) as { id?: string; error?: string };
  } catch {
    body = null;
  }
  if (result.status < 200 || result.status >= 300 || !body?.id) {
    const message = body?.error === 'too_large'
      ? 'Le document est trop lourd (25 Mo au plus).'
      : body?.error === 'too_many_uploads'
        ? 'Trop d’envois récents : réessayez dans une heure.'
        : 'Le document n’a pas pu être envoyé. Vérifiez votre connexion et réessayez.';
    throw new ApiError(result.status, message, body?.error);
  }
  return body.id;
}

/** File details from storage: its type decides how it is shown. */
export function fileInfo(fileId: string) {
  return web<{ id: string; filename: string; size: number; mime: string }>(`/api/files/${encodeURIComponent(fileId)}/meta`);
}

/** Downloads a stored document into the app's documents folder (to be shown, never shared). */
export async function downloadDocument(fileId: string, extension: string): Promise<File> {
  const target = new File(documentsFolder(), `${fileId}.${extension}`);
  if (target.exists) target.delete();
  return File.downloadFileAsync(`${SERVER_URL}/api/files/${encodeURIComponent(fileId)}`, target, {
    headers: { Cookie: await sessionCookie(), ...CLIENT_HEADER },
  });
}

/**
 * An address that opens one of Solar's pages in the app's web view, signed in as the app is:
 * a code valid one minute and once (apps/web/app/api/mobile/web-session).
 */
export async function signedInPageUrl(path: string): Promise<string> {
  const { code } = await web<{ code: string }>('/api/mobile/web-session', { method: 'POST', body: {} });
  return `${SERVER_URL}/api/mobile/web-session?code=${encodeURIComponent(code)}&to=${encodeURIComponent(path)}`;
}
