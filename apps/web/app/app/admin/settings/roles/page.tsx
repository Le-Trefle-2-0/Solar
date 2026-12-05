import {constructMetadata} from "@/lib/metadata";
import {requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {RolesManager} from "@/components/admin/roles-manager";

export const metadata = constructMetadata({title: "Configuration • Rôles et permissions", noIndex: true});

export default async function RolesSettingsPage() {
    await requireSettingsSection("roles");
    return (
        <SettingsSection id="roles">
            <RolesManager/>
        </SettingsSection>
    );
}
