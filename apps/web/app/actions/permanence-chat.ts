"use server";

import {getAccess} from "@/lib/userPermissions";
import {chatPermanenceId} from "@/lib/channel-resolve";

/**
 * The channel "Chat permanence" shows now, for the sidebar's unread mark: it changes from one
 * permanence to the next while a page stays open.
 */
export async function chatPermanenceChannelAction(): Promise<string | null> {
    if (!await getAccess()) return null;
    return chatPermanenceId(new Date());
}
