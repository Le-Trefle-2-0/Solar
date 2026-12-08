import {auth} from "@/lib/auth"; // path to your auth file
import {toNextJsHandler} from "better-auth/next-js";
import {BodyTooLarge, withBodyWithin} from "@/lib/security/bodyLimit";

const handler = toNextJsHandler(auth);

/**
 * Better Auth reads the whole body before anything measures it, on endpoints anyone can call: at
 * most this much (the profile photo, a data URL of 400,000 characters, is the largest body sent).
 */
const MAX_AUTH_BODY_BYTES = 512 * 1024;

export const POST = async (req: Request) => {
    let limited: Request;
    try {
        limited = await withBodyWithin(req, MAX_AUTH_BODY_BYTES);
    } catch (e) {
        if (e instanceof BodyTooLarge) return Response.json({message: "Requête trop volumineuse."}, {status: 413});
        throw e;
    }
    return await handler.POST(limited);
};

export const GET = async (req: Request) => {
    return await handler.GET(req);
};
