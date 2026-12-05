import prisma from "@/lib/prisma";
import {DEFAULT_ROLE} from "@/lib/permissions";
import {constructMetadata} from "@/lib/metadata";
import {jsonSetting, readSettings, requireSettingsSection} from "@/lib/settingsAccess";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {PlanningDefaults, type RoleSlotSetting} from "@/components/admin/settings/planning-defaults";

export const metadata = constructMetadata({title: "Configuration • Planning", noIndex: true});

export default async function PlanningSettingsPage() {
    await requireSettingsSection("planning");
    const [settings, roles] = await Promise.all([
        readSettings(["planning_default_slots"]),
        prisma.role.findMany({where: {name: {not: DEFAULT_ROLE}}, orderBy: {weight: "desc"}, select: {id: true, name: true}})
            .catch(() => []),
    ]);
    const slots = jsonSetting<unknown>(settings, "planning_default_slots", []);
    return (
        <SettingsSection id="planning">
            <PlanningDefaults initialSlots={Array.isArray(slots) ? slots as RoleSlotSetting[] : []} roles={roles}/>
        </SettingsSection>
    );
}
