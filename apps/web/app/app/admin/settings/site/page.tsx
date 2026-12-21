import {constructMetadata} from "@/lib/metadata";
import {readSettings, requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {WidgetSettings} from "@/components/admin/settings/widget-settings";
import {TeamSettings} from "@/components/admin/team-settings";
import {GroqModelSetting} from "@/components/admin/settings/groq-model-setting";

export const metadata = constructMetadata({title: "Configuration • Site public", noIndex: true});

export default async function SiteSettingsPage() {
    await requireSettingsSection("site");
    const settings = await readSettings(["widget_enabled"]);
    return (
        <SettingsSection id="site">
            <WidgetSettings initialEnabled={settings.get("widget_enabled") !== "false"}/>
            <TeamSettings/>
            <GroqModelSetting/>
        </SettingsSection>
    );
}
