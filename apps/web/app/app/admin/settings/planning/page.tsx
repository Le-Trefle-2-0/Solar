import prisma from "@/lib/prisma";
import {DEFAULT_ROLE} from "@/lib/permissions";
import {constructMetadata} from "@/lib/metadata";
import {jsonSetting, readSettings, requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {PlanningDefaults, type RoleSlotSetting} from "@/components/admin/settings/planning-defaults";
import {WeeklyCapSetting} from "@/components/admin/settings/weekly-cap-setting";

/** The weekly cap of permanences per member (apps/api/src/lib/planningRules.ts) */
const WEEKLY_CAP_KEY = "planning_weekly_cap";

export const metadata = constructMetadata({title: "Configuration • Planning", noIndex: true});

export default async function PlanningSettingsPage() {
    await requireSettingsSection("planning");
    const [settings, roles] = await Promise.all([
        readSettings(["planning_default_slots", WEEKLY_CAP_KEY]),
        prisma.role.findMany({where: {name: {not: DEFAULT_ROLE}}, orderBy: {weight: "desc"}, select: {id: true, name: true}})
            .catch(() => []),
    ]);
    const slots = jsonSetting<unknown>(settings, "planning_default_slots", []);
    const cap = Number(settings.get(WEEKLY_CAP_KEY));
    return (
        <SettingsSection id="planning">
            <WeeklyCapSetting initial={Number.isInteger(cap) && cap > 0 ? cap : 0}/>
            <PlanningDefaults initialSlots={Array.isArray(slots) ? slots as RoleSlotSetting[] : []} roles={roles}/>
        </SettingsSection>
    );
}
