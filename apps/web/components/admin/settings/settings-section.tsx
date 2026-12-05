import type {ReactNode} from "react";
import {settingsSection, type SettingsSectionId} from "@/lib/settings-sections";

/** A configuration section: its title and what it covers, then its cards. */
export function SettingsSection({id, children}: {id: SettingsSectionId; children: ReactNode}) {
    const section = settingsSection(id);
    return (
        <section className="flex flex-col gap-6" aria-labelledby="settings-section-title">
            <header className="flex flex-col gap-1">
                <h2 id="settings-section-title" className="text-xl font-semibold tracking-tight">{section.label}</h2>
                <p className="text-sm text-muted-foreground">{section.description}</p>
            </header>
            {children}
        </section>
    );
}
