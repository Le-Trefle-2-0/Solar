import {NextResponse} from "next/server";
import {ALLOWED_UPLOAD_TYPES, MAX_UPLOAD_BYTES} from "@/lib/security/fileAccess";
import {getViewer, storageFetch} from "@/lib/storageClient";
import {BodyTooLarge, withBodyWithin} from "@/lib/security/bodyLimit";
import {takeToken} from "@/lib/security/actionRateLimit";
import prisma from "@/lib/prisma";

const HOUR = 60 * 60 * 1000;
/** Uploads per member: a few documents, a logo, product photos; never a disk filled by a loop */
const UPLOADS_PER_HOUR = {max: 30, windowMs: HOUR};
const MAX_UPLOADS_PER_DAY = 100;

// Upload a document. The uploader is recorded so only they (or a reviewer) can read it back (#211).
export async function POST(req: Request) {
    const viewer = await getViewer();
    if (!viewer) return NextResponse.json({error: "unauthorized"}, {status: 401});

    const declared = Number(req.headers.get("content-length") || 0);
    if (declared > MAX_UPLOAD_BYTES + 1024 * 1024) return NextResponse.json({error: "too_large"}, {status: 413});

    if (!takeToken(`upload:${viewer.userId}`, UPLOADS_PER_HOUR)) {
        return NextResponse.json({error: "too_many_uploads"}, {status: 429});
    }
    const lastDay = await prisma.file.count({where: {uploadedById: viewer.userId, createdAt: {gt: new Date(Date.now() - 24 * HOUR)}}});
    if (lastDay >= MAX_UPLOADS_PER_DAY) return NextResponse.json({error: "too_many_uploads"}, {status: 429});

    let file: FormDataEntryValue | null;
    try {
        // Counted as it arrives, a body without Content-Length included (lib/security/bodyLimit.ts)
        file = (await (await withBodyWithin(req, MAX_UPLOAD_BYTES + 1024 * 1024)).formData()).get("file");
    } catch (e) {
        if (e instanceof BodyTooLarge) return NextResponse.json({error: "too_large"}, {status: 413});
        return NextResponse.json({error: "invalid_body"}, {status: 400});
    }
    if (!(file instanceof File)) return NextResponse.json({error: "no_file"}, {status: 400});
    if (file.size > MAX_UPLOAD_BYTES) return NextResponse.json({error: "too_large"}, {status: 413});
    if (!ALLOWED_UPLOAD_TYPES.has(file.type)) return NextResponse.json({error: "unsupported_type"}, {status: 415});

    const forward = new FormData();
    forward.append("file", file, file.name);
    try {
        const res = await storageFetch("/v1/files", {
            method: "POST",
            body: forward,
            headers: {"x-uploaded-by": viewer.userId},
        });
        if (!res.ok) {
            console.error("[files] storage upload failed:", res.status, await res.text());
            return NextResponse.json({error: "upload_failed"}, {status: res.status === 415 || res.status === 413 ? res.status : 502});
        }
        const {id} = await res.json();
        return NextResponse.json({id});
    } catch (e) {
        console.error("[files] storage unreachable:", e);
        return NextResponse.json({error: "upload_failed"}, {status: 502});
    }
}
