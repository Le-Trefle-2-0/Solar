import {auth} from "@/lib/auth";
import {can, getAccess} from "@/lib/userPermissions";
import {headers} from "next/headers";
import {notFound, redirect} from "next/navigation";
import {Page} from "@/components/ui";
import {constructMetadata} from "@/lib/metadata";
import {LiveView} from "./view";

export const metadata = constructMetadata({
    title: "Suivi de permanence",
    noIndex: true,
});

/**
 * The permanence in progress, live: the active manager's board (#338). Those who may assign
 * écoutes reach it; the écoutes themselves are shown to the active manager only (#333, #334).
 */
export default async function LivePage() {
    const session = await auth.api.getSession({
        headers: await headers()
    });
    if (!session) redirect('/auth/sign-in');

    const access = await getAccess();
    if (!access || !can(access.permissions, 'tickets.attribute')) notFound();

    return (
        <Page title="Suivi de permanence" description="La permanence en cours : les écoutes ouvertes, depuis combien de temps, et qui peut répondre.">
            <LiveView mayStats={can(access.permissions, 'management.view_stats')}/>
        </Page>
    );
}
