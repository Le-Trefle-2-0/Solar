import {redirect} from "next/navigation";
import {getAccess} from "@/lib/userPermissions";
import {resolveChannels} from "@/lib/channel-resolve";

/**
 * A message link (lib/channel-mentions.ts): opens its channel's page on that message, for a member
 * who may open the channel; anyone else lands on the home page, learning nothing of it.
 */
export default async function MessageLink({params}: {params: Promise<{channelId: string; messageId: string}>}) {
    const {channelId, messageId} = await params;
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    const id = Number(messageId);
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(channelId) || !Number.isInteger(id) || id <= 0) redirect("/app");

    const [ref] = await resolveChannels(access, [channelId]);
    if (!ref || ref.locked || !ref.href) redirect("/app");
    // A past permanence has no page of its own: its day in the planning
    if (ref.href.startsWith("/app/planning")) redirect(ref.href);
    redirect(`${ref.href}${ref.href.includes("?") ? "&" : "?"}message=${id}`);
}
