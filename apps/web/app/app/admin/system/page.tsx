import {notFound, redirect} from "next/navigation";
import {can, getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {SYSTEM_SERVICES} from "@/lib/systemServer";
import {SystemView} from "@/components/admin/system/system-view";

export const metadata = constructMetadata({title: "Journaux et diagnostic", noIndex: true});

/** For the system administrators: the services' state, their logs and a few diagnostics. */
export default async function SystemPage() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "system.debug")) notFound();
    return (
        <Page title="Journaux et diagnostic"
              description="L'état des services, leurs journaux et quelques outils pour comprendre un problème. Les journaux contiennent des adresses IP : à ne pas partager.">
            <SystemView services={SYSTEM_SERVICES.map(s => ({id: s.id, label: s.label}))}/>
        </Page>
    );
}
