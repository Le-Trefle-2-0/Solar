import {redirect} from "next/navigation";
import {Chat} from "@/components/chat";
import {getAccess} from "@/lib/userPermissions";
import {directParticipants, isDirectChannel} from "@/lib/direct-messages";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";

export const metadata = constructMetadata({
    title: "Message privé",
    noIndex: true,
});

/** A direct conversation: only its two members get here; anyone else learns nothing of it. */
export default async function DirectMessagePage({params}: { params: Promise<{ channelId: string }> }) {
    const {channelId} = await params;
    const access = await getAccess();
    if (!access || typeof channelId !== "string" || channelId.length > 64 || !isDirectChannel(channelId)) redirect("/app");
    if (!(await directParticipants(channelId)).includes(access.userId)) redirect("/app");

    return (
        <Page title="Message privé" description="Conversation privée" className="p-0" hideHeader>
            <Chat channelID={channelId} statusID={0}/>
        </Page>
    );
}
