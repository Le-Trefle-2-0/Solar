import {constructMetadata} from "@/lib/metadata";
import {jsonSetting, readSettings, requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {MonitoringCategories} from "@/components/admin/settings/monitoring-categories";
import {QuickRepliesSettings} from "@/components/admin/quick-replies-settings";
import {ReceptionCutoffSettings} from "@/components/admin/settings/reception-cutoff";
import {parseCutoff} from "@/lib/reception-cutoff";

export const metadata = constructMetadata({title: "Configuration • Écoutes", noIndex: true});

export default async function ListeningSettingsPage() {
    await requireSettingsSection("ecoutes");
    const settings = await readSettings(["monitoring_categories", "reception_cutoff_minutes"]);
    const categories = jsonSetting<unknown>(settings, "monitoring_categories", []);
    return (
        <SettingsSection id="ecoutes">
            <MonitoringCategories
                initialCategories={Array.isArray(categories) ? categories.filter((c): c is string => typeof c === "string") : []}/>
            <ReceptionCutoffSettings initial={parseCutoff(settings.get("reception_cutoff_minutes"))}/>
            <QuickRepliesSettings/>
        </SettingsSection>
    );
}
