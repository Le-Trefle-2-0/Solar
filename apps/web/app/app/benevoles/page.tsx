import {redirect} from "next/navigation";
import {Chat} from "@/components/chat";
import {getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {VOLUNTEERS_CHANNEL_ID} from "@/lib/security/channelAccess";

export const metadata = constructMetadata({
    title: "Chat bénévoles",
    noIndex: true,
});

/** The volunteers' chat, open to every member; bridged with a Discord channel when set up. */
export default async function VolunteersChatPage() {
    if (!await getAccess()) redirect("/auth/sign-in");
    return (
        <Page title="Chat bénévoles" description="Discussion entre bénévoles" className="p-0" hideHeader>
            <Chat channelID={VOLUNTEERS_CHANNEL_ID} statusID={0}/>
        </Page>
    );
}
