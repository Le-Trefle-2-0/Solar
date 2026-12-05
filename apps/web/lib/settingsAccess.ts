import {redirect} from "next/navigation";
import {can, getAccess} from "@/lib/userPermissions";
import {SETTINGS_PATH, settingsSection, type SettingsSectionId} from "@/lib/settings-sections";
import prisma from "@/lib/prisma";

/** Opens a configuration section to the holders of its permission; the others go back to the menu. */
export async function requireSettingsSection(id: SettingsSectionId) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, settingsSection(id).permission)) redirect(SETTINGS_PATH);
    return access;
}

/** Stored settings by key, read in one query (missing keys are absent). */
export async function readSettings(keys: string[]): Promise<Map<string, string>> {
    try {
        const rows = await prisma.settings.findMany({where: {key: {in: keys}}});
        return new Map(rows.map(r => [r.key, r.value]));
    } catch (e) {
        console.error("[settings] read failed:", e instanceof Error ? e.message : e);
        return new Map();
    }
}

/** A JSON setting, or the fallback when absent or malformed. */
export function jsonSetting<T>(settings: Map<string, string>, key: string, fallback: T): T {
    const raw = settings.get(key);
    if (!raw) return fallback;
    try {
        return JSON.parse(raw) as T;
    } catch {
        console.error(`[settings] ${key} is not valid JSON`);
        return fallback;
    }
}
