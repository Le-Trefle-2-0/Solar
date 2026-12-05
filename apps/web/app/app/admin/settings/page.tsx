import {redirect} from "next/navigation";
import {getAccess} from "@/lib/userPermissions";
import {openSettingsSections, SETTINGS_PATH} from "@/lib/settings-sections";

/** The configuration opens on the first section one may change. */
export default async function SettingsIndex() {
    const access = await getAccess();
    const first = access ? openSettingsSections(access.permissions)[0] : undefined;
    redirect(first ? `${SETTINGS_PATH}/${first.id}` : "/app");
}
