import { File } from 'expo-file-system';
import { degrees, PDFDocument, rgb, StandardFonts, type PDFImage } from 'pdf-lib';

import { documentsFolder } from '@/lib/web';

/**
 * The administrative documents as the volunteer sends them from the phone: scanned pages, a photo
 * or a PDF (France Identité's attestation), always turned into one PDF carrying the same
 * watermark as on the website (apps/web/lib/watermark.ts): « Le Trefle 2.0 - Expire le … », a
 * year ahead, across every page, so that a copy cannot serve elsewhere.
 */

/** 25 MB, as the storage accepts (apps/web/lib/security/fileAccess.ts) */
export const MAX_DOCUMENT_BYTES = 25 * 1024 * 1024;
const A4: [number, number] = [595.28, 841.89];
const MARGIN = 24;

export interface PreparedDocument {
  /** The watermarked PDF, in the app's documents folder */
  file: File;
  pages: number;
  /** Shown to the volunteer: « 2 pages scannées », « attestation.pdf » */
  label: string;
}

const dayMonthYear = new Intl.DateTimeFormat('fr-FR', { day: '2-digit', month: '2-digit', year: 'numeric' });

/** The website's watermark, drawn on every page. */
async function watermark(pdf: PDFDocument) {
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const expiry = new Date();
  expiry.setFullYear(expiry.getFullYear() + 1);
  const text = `Le Trefle 2.0 - Expire le ${dayMonthYear.format(expiry)}`;
  const fontSize = 15;
  const textWidth = font.widthOfTextAtSize(text, fontSize);
  const palette = [rgb(0.8, 0.2, 0.2), rgb(0.2, 0.8, 0.2), rgb(0.2, 0.2, 0.8), rgb(0.6, 0.6, 0.6)];
  const stepX = textWidth * 1.5;
  const stepY = fontSize * 6;
  for (const page of pdf.getPages()) {
    const { width, height } = page.getSize();
    for (let y = -height; y < height * 2; y += stepY) {
      for (let x = -width; x < width * 2; x += stepX) {
        const color = palette[(Math.abs(Math.floor(x / stepX)) + Math.abs(Math.floor(y / stepY))) % palette.length];
        page.drawText(text, { x, y, size: fontSize, font, color, opacity: 0.25, rotate: degrees(30) });
      }
    }
  }
}

/**
 * A photo's EXIF orientation (1 upright, 3 upside down, 6 to turn a quarter clockwise, 8 a quarter
 * anticlockwise; the mirrored ones as their turn): phones store photos as taken and say how to
 * show them, which a PDF ignores.
 */
export function jpegOrientation(bytes: Uint8Array): 1 | 3 | 6 | 8 {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let offset = 2;
  while (offset + 4 <= bytes.length && bytes[offset] === 0xff) {
    const marker = bytes[offset + 1];
    const length = view.getUint16(offset + 2);
    // APP1 « Exif\0\0 », then a TIFF header
    if (marker === 0xe1 && view.getUint32(offset + 4) === 0x45786966 && view.getUint16(offset + 8) === 0) {
      const tiff = offset + 10;
      if (tiff + 8 > bytes.length) return 1;
      const little = view.getUint16(tiff) === 0x4949;
      const ifd = tiff + view.getUint32(tiff + 4, little);
      if (ifd + 2 > bytes.length) return 1;
      const entries = view.getUint16(ifd, little);
      for (let i = 0; i < entries; i++) {
        const entry = ifd + 2 + i * 12;
        if (entry + 12 > bytes.length) return 1;
        if (view.getUint16(entry, little) === 0x0112) {
          const value = view.getUint16(entry + 8, little);
          return value === 3 || value === 4 ? 3 : value === 5 || value === 6 ? 6 : value === 7 || value === 8 ? 8 : 1;
        }
      }
      return 1;
    }
    // Start of the image data: no EXIF before it
    if (marker === 0xda) return 1;
    offset += 2 + length;
  }
  return 1;
}

/** Each image on its own A4 page (landscape for a landscape image), upright, as large as it fits. */
function addImagePage(pdf: PDFDocument, image: PDFImage, orientation: 1 | 3 | 6 | 8 = 1) {
  const quarter = orientation === 6 || orientation === 8;
  // The image as it shows, once turned
  const shown = quarter ? { width: image.height, height: image.width } : { width: image.width, height: image.height };
  const [w, h] = shown.width > shown.height ? [A4[1], A4[0]] : A4;
  const scale = Math.min((w - 2 * MARGIN) / shown.width, (h - 2 * MARGIN) / shown.height);
  const drawn = { width: image.width * scale, height: image.height * scale };
  // Where the turned image's box starts (bottom left); pdf-lib turns around the drawing point
  const bx = (w - shown.width * scale) / 2;
  const by = (h - shown.height * scale) / 2;
  const page = pdf.addPage([w, h]);
  if (orientation === 6) page.drawImage(image, { x: bx, y: by + drawn.width, ...drawn, rotate: degrees(-90) });
  else if (orientation === 8) page.drawImage(image, { x: bx + drawn.height, y: by, ...drawn, rotate: degrees(90) });
  else if (orientation === 3) page.drawImage(image, { x: bx + drawn.width, y: by + drawn.height, ...drawn, rotate: degrees(180) });
  else page.drawImage(image, { x: bx, y: by, ...drawn });
}

async function save(pdf: PDFDocument, label: string): Promise<PreparedDocument> {
  await watermark(pdf);
  pdf.setTitle('Document transmis à Le Trèfle 2.0');
  pdf.setProducer('Solar');
  const bytes = await pdf.save();
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) {
    throw new Error('Le document est trop lourd (25 Mo au plus) : scannez moins de pages ou choisissez un fichier plus léger.');
  }
  const file = new File(documentsFolder(), `document-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.pdf`);
  file.create({ overwrite: true });
  await file.write(bytes);
  return { file, pages: pdf.getPageCount(), label };
}

const isPng = (bytes: Uint8Array) => bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47;
const isJpeg = (bytes: Uint8Array) => bytes[0] === 0xff && bytes[1] === 0xd8;
const isPdf = (bytes: Uint8Array) => bytes[0] === 0x25 && bytes[1] === 0x50 && bytes[2] === 0x44 && bytes[3] === 0x46;

async function addImage(pdf: PDFDocument, bytes: Uint8Array) {
  if (isJpeg(bytes)) return addImagePage(pdf, await pdf.embedJpg(bytes), jpegOrientation(bytes));
  if (isPng(bytes)) return addImagePage(pdf, await pdf.embedPng(bytes));
  throw new Error('Format d’image non pris en charge : choisissez une photo JPEG ou PNG, ou un PDF.');
}

/** Scanned pages (JPEG files) as one watermarked PDF. */
export async function documentFromScan(pages: string[]): Promise<PreparedDocument> {
  const pdf = await PDFDocument.create();
  for (const uri of pages) await addImage(pdf, await new File(uri).bytes());
  return save(pdf, pages.length > 1 ? `${pages.length} pages scannées` : '1 page scannée');
}

/** A file the volunteer chose (a PDF, a JPEG or PNG photo) as one watermarked PDF. */
export async function documentFromFile(uri: string, name: string): Promise<PreparedDocument> {
  const bytes = await new File(uri).bytes();
  if (bytes.byteLength > MAX_DOCUMENT_BYTES) throw new Error('Le fichier est trop lourd (25 Mo au plus).');
  if (isPdf(bytes)) {
    let pdf: PDFDocument;
    try {
      pdf = await PDFDocument.load(bytes);
    } catch {
      throw new Error('Ce PDF ne peut pas être lu (protégé par un mot de passe, ou abîmé).');
    }
    return save(pdf, name);
  }
  const pdf = await PDFDocument.create();
  await addImage(pdf, bytes);
  return save(pdf, name);
}
