import {redirect} from "next/navigation";
import {Chat} from "@/components/chat";
import {getAccess} from "@/lib/userPermissions";
import {chatPermanenceId} from "@/lib/channel-resolve";

import {constructMetadata} from "@/lib/metadata";

export const metadata = constructMetadata({
    title: "Chat",
    noIndex: true,
});

export default async function MainChat() {
    // Its own check: a partial render can reach this page without running the layout's
    if (!await getAccess()) redirect('/auth/sign-in');

    // The same rule as the sidebar's unread mark (lib/channel-resolve.ts): going on, else ended
    // within 2 hours, else the next one
    const channelID = await chatPermanenceId(new Date());

    if (channelID) {
        return (
            <Chat channelID={channelID} statusID={0}/>
        )
    }

    return (
        <div className="flex justify-center items-center w-full h-svh">
            <h1 className="scroll-m-20 text-center text-4xl font-extrabold tracking-tight text-balance">
                Aucune permanence en cours ni programmée
            </h1>
        </div>
    );
}
