import {constructMetadata} from "@/lib/metadata";
import {requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {DiscordBotSetup} from "@/components/admin/discord-bot-setup";

export const metadata = constructMetadata({title: "Configuration • Discord", noIndex: true});

export default async function DiscordSettingsPage() {
    await requireSettingsSection("discord");
    return (
        <SettingsSection id="discord">
            <DiscordBotSetup/>
        </SettingsSection>
    );
}
