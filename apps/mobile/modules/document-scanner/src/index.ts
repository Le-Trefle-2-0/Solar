import { requireOptionalNativeModule } from 'expo';
import { Platform } from 'react-native';

/**
 * Scanning paper documents with the system's scanner (VisionKit on iPhone and iPad, Google's
 * document scanner on Android: edges found, pages straightened), and drawing a PDF's pages as
 * images, so that identity documents never leave the app to be shown (ios/…, android/…).
 * Pages are written to a temporary folder: clearTemporaryFiles() once they are sent or seen.
 */
type DocumentScannerModule = {
  isScanAvailable(): boolean;
  scan(maxPages: number): Promise<{ pages: string[] } | null>;
  renderPdf(uri: string, width: number, maxPages: number): Promise<string[]>;
  clearTemporaryFiles(): void;
};

const native = Platform.OS === 'web' ? null : requireOptionalNativeModule<DocumentScannerModule>('DocumentScanner');

/** Whether this build and this device can scan (false on builds made before the scanner). */
export function isScanAvailable(): boolean {
  try {
    return native?.isScanAvailable() ?? false;
  } catch {
    return false;
  }
}

/** The pages scanned, as JPEG file URIs; null when cancelled. */
export async function scanDocument(maxPages = 6): Promise<string[] | null> {
  if (!native) throw new Error('Le scanner de documents n’est pas disponible dans cette version de Solar.');
  const result = await native.scan(maxPages);
  return result?.pages.length ? result.pages : null;
}

/** Whether PDF pages can be drawn in this build. */
export const canRenderPdf = () => !!native;

/** The first pages of a PDF file, drawn `width` points wide, as JPEG file URIs. */
export async function renderPdf(uri: string, width: number, maxPages = 10): Promise<string[]> {
  if (!native) throw new Error('Les PDF ne peuvent pas être affichés dans cette version de Solar.');
  return native.renderPdf(uri, width, maxPages);
}

/** Deletes the pages scanned or drawn. */
export function clearTemporaryFiles() {
  try {
    native?.clearTemporaryFiles();
  } catch {
    // Nothing to clear
  }
}
