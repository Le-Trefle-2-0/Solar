import {constructMetadata} from "@/lib/metadata";
import {readSettings, requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {DiscordBotSetup} from "@/components/admin/discord-bot-setup";
import {ReceptionNoticeSettings} from "@/components/admin/settings/reception-notice";

export const metadata = constructMetadata({title: "Configuration • Discord", noIndex: true});

export default async function DiscordSettingsPage() {
    await requireSettingsSection("discord");
    const settings = await readSettings(["reception_notice"]);
    return (
        <SettingsSection id="discord">
            <DiscordBotSetup/>
            <ReceptionNoticeSettings initial={settings.get("reception_notice") ?? null}/>
        </SettingsSection>
    );
}
