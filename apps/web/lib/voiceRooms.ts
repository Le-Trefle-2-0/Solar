import prisma from "@/lib/prisma";
import {broadcast} from "@/lib/broadcast";

/**
 * Ends the voice calls of these écoutes (as the API's endVoiceCall): back to text, and the voice
 * service closes the room, so whoever is still in it, a volunteer just removed included, is
 * disconnected at once.
 */
export async function endTicketCalls(channelIds: string[]) {
    const base = (process.env.VOICE_INTERNAL_URL || "http://localhost:3003").replace(/\/$/, "");
    for (const channelId of channelIds) {
        await prisma.ticket.updateMany({where: {channelId}, data: {voice: false, voiceSupportAt: null}});
        try {
            await fetch(`${base}/internal/rooms/close`, {
                method: "POST",
                headers: {"Content-Type": "application/json", Authorization: `Bearer ${process.env.INTERNAL_API_SECRET}`},
                body: JSON.stringify({type: "ticket", channelId}),
                signal: AbortSignal.timeout(3000),
            });
        } catch (e) {
            console.warn("[voice] could not close room", channelId, e);
        }
        await broadcast(channelId, "ticketVoice", {channelId, voice: false});
    }
}

/**
 * A member who may no longer be in any call (account closed): the voice service disconnects every
 * connection of theirs, in écoutes, permanences and private calls alike; the others stay.
 */
export async function disconnectFromCalls(userId: string) {
    const base = (process.env.VOICE_INTERNAL_URL || "http://localhost:3003").replace(/\/$/, "");
    try {
        await fetch(`${base}/internal/users/disconnect`, {
            method: "POST",
            headers: {"Content-Type": "application/json", Authorization: `Bearer ${process.env.INTERNAL_API_SECRET}`},
            body: JSON.stringify({userId}),
            signal: AbortSignal.timeout(3000),
        });
    } catch (e) {
        console.warn("[voice] could not disconnect", userId, e);
    }
}
