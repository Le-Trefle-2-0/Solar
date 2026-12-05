import {ReactNode} from "react";
import {redirect} from "next/navigation";
import {getAccess} from "@/lib/userPermissions";
import {openSettingsSections} from "@/lib/settings-sections";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {SettingsNav} from "@/components/admin/settings/settings-nav";

export const metadata = constructMetadata({title: "Configuration", noIndex: true});

/** Every setting shared by the association, one section per domain, each behind its permission. */
export default async function SettingsLayout({children}: {children: ReactNode}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    const sections = openSettingsSections(access.permissions);
    if (!sections.length) redirect("/app");
    return (
        <Page title="Configuration"
              description="Les réglages communs à toute l'association, rangés par domaine.">
            {/* The sections are in the sidebar; on phones, where it is a drawer, a row above the page too */}
            <div className="flex flex-col gap-6">
                <SettingsNav sections={sections.map(s => ({id: s.id, label: s.label}))}/>
                <div className="min-w-0">{children}</div>
            </div>
        </Page>
    );
}
