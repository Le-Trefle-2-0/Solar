"use client";

import {useId, useState} from "react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label} from "@/components/ui";
import {saveSetting} from "./save-setting";

/** Read by the API (apps/api/src/lib/planningRules.ts: WEEKLY_CAP_KEY, MAX_WEEKLY_CAP) */
const WEEKLY_CAP_KEY = "planning_weekly_cap";
const MAX = 14;

/**
 * Digital well-being: how many permanences a member may sign up for per week. A week, because
 * permanences are planned week by week (registrations close on Monday noon) and overload is felt
 * over a few days in a row; a monthly limit would allow a whole month's permanences in one week.
 * Beyond it, a volunteer cannot sign themself up; a manager registering them is asked to confirm,
 * to fill a gap.
 */
export function WeeklyCapSetting({initial}: {initial: number}) {
    const id = useId();
    const [value, setValue] = useState(String(initial));
    const [saved, setSaved] = useState(initial);

    const save = async () => {
        const n = Number(value);
        if (!Number.isInteger(n) || n < 0 || n > MAX) {
            toast.error(`Un nombre entier de 0 à ${MAX}.`);
            setValue(String(saved));
            return;
        }
        if (n === saved) return;
        try {
            await saveSetting(WEEKLY_CAP_KEY, String(n));
            setSaved(n);
            toast.success(n ? `${n} permanence${n > 1 ? "s" : ""} par semaine au plus` : "Plus de limite par semaine");
        } catch {
            setValue(String(saved));
            toast.error("Erreur lors de la mise à jour");
        }
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Permanences par semaine</CardTitle>
                <CardDescription>
                    Pour que personne ne s&apos;épuise : au-delà, un·e bénévole ne peut plus s&apos;inscrire soi-même cette
                    semaine-là (du lundi au dimanche). Un·e référent·e peut encore l&apos;inscrire, après confirmation, pour combler
                    un manque. 0 : pas de limite.
                </CardDescription>
            </CardHeader>
            <CardContent>
                <div className="flex items-center gap-3">
                    <Label htmlFor={id}>Maximum par bénévole</Label>
                    <Input id={id} type="number" inputMode="numeric" min={0} max={MAX} step={1} className="w-24"
                           value={value} onChange={e => setValue(e.target.value)} onBlur={() => void save()}
                           onKeyDown={e => {
                               if (e.key === "Enter") void save();
                           }}/>
                    <span className="text-sm text-muted-foreground">{saved ? "par semaine" : "pas de limite"}</span>
                </div>
            </CardContent>
        </Card>
    );
}
