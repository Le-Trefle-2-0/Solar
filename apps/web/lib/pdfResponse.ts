/** A PDF to download, never cached by a shared cache: it carries personal data. */
export function pdfResponse(pdf: Uint8Array, filename: string, inline = false) {
    const ascii = filename.normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7e]/g, "_").replace(/"/g, "");
    return new Response(Buffer.from(pdf), {
        headers: {
            "content-type": "application/pdf",
            "content-length": String(pdf.byteLength),
            "content-disposition": `${inline ? "inline" : "attachment"}; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(filename)}`,
            "cache-control": "private, no-store",
            "x-content-type-options": "nosniff",
        },
    });
}
