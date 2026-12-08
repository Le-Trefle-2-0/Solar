"use client";

import {useId, useState} from "react";
import {Button} from "@/components/ui/button";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Input} from "@/components/ui/input";
import {Label} from "@/components/ui/label";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {Switch} from "@/components/ui/switch";
import {usePermissions} from "@/hooks/use-permissions";
import type {NotificationPreferences} from "@/lib/notification-rules";

const HOUR = 60 * 60 * 1000;
const PAUSES: {value: string; label: string; ms: number}[] = [
    {value: "3h", label: "3 heures", ms: 3 * HOUR},
    {value: "24h", label: "24 heures", ms: 24 * HOUR},
    {value: "3d", label: "3 jours", ms: 3 * 24 * HOUR},
    {value: "7d", label: "7 jours", ms: 7 * 24 * HOUR},
];

const untilFormat = new Intl.DateTimeFormat("fr-FR", {weekday: "long", day: "numeric", month: "long", hour: "2-digit", minute: "2-digit"});

/** "2026-12-24T18:00" for a datetime-local field, in the computer's time zone. */
const localInput = (d: Date) => {
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

/**
 * Reinforcement calls, on the mobile app: a manager short of volunteers during a permanence calls
 * everyone who may take écoutes. Take them or not, say whether a voice reinforcement suits too
 * (those who may take voice écoutes), and pause them for some time off.
 */
export function ReinforcementSettings({prefs, disabled, save}: {
    prefs: NotificationPreferences;
    disabled: boolean;
    save: (changes: Partial<NotificationPreferences>) => Promise<void>;
}) {
    const ids = useId();
    const {can} = usePermissions();
    const [date, setDate] = useState(() => localInput(new Date(Date.now() + 24 * HOUR)));
    // The clock, read once per visit of the page
    const [now] = useState(() => Date.now());
    const paused = prefs.reinforcementPausedUntil && new Date(prefs.reinforcementPausedUntil).getTime() > now
        ? new Date(prefs.reinforcementPausedUntil)
        : null;

    return (
        <Card>
            <CardHeader>
                <CardTitle>Appels à renfort</CardTitle>
                <CardDescription>
                    Quand une permanence manque de bénévoles, la personne qui la coordonne peut appeler du renfort :
                    vous recevez une notification sur l&apos;application mobile, même si l&apos;application de bureau est ouverte.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-6">
                <div className="flex items-center justify-between gap-4">
                    <Label htmlFor={`${ids}-on`}>Recevoir les appels à renfort</Label>
                    <Switch id={`${ids}-on`} disabled={disabled} checked={prefs.reinforcementCalls}
                            onCheckedChange={v => void save({reinforcementCalls: v})}/>
                </div>
                {prefs.reinforcementCalls && can("tickets.launch_voice") && (
                    <div className="flex items-center justify-between gap-4">
                        <div className="space-y-0.5">
                            <Label htmlFor={`${ids}-voice`}>Disponible pour un renfort vocal</Label>
                            <p className="text-sm text-muted-foreground">
                                Recevoir aussi les appels à renfort vocal, pour prendre des écoutes en vocal.
                            </p>
                        </div>
                        <Switch id={`${ids}-voice`} disabled={disabled} checked={!!prefs.reinforcementVoice}
                                onCheckedChange={v => void save({reinforcementVoice: v})}/>
                    </div>
                )}
                {prefs.reinforcementCalls && (
                    <div className="space-y-3">
                        <div className="flex items-center justify-between gap-4">
                            <div className="space-y-0.5">
                                <Label htmlFor={`${ids}-pause`}>Pause</Label>
                                <p className="text-sm text-muted-foreground">
                                    {paused ? `En pause jusqu'au ${untilFormat.format(paused)}.` : "Pour quelques heures, ou un congé."}
                                </p>
                            </div>
                            {paused ? (
                                <Button variant="outline" disabled={disabled} onClick={() => void save({reinforcementPausedUntil: null})}>Reprendre</Button>
                            ) : (
                                <Select disabled={disabled} onValueChange={v => {
                                    const pause = PAUSES.find(p => p.value === v);
                                    if (pause) void save({reinforcementPausedUntil: new Date(Date.now() + pause.ms).toISOString()});
                                }}>
                                    <SelectTrigger id={`${ids}-pause`} className="w-[220px]">
                                        <SelectValue placeholder="Mettre en pause…"/>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {PAUSES.map(p => <SelectItem key={p.value} value={p.value}>{`Pendant ${p.label}`}</SelectItem>)}
                                    </SelectContent>
                                </Select>
                            )}
                        </div>
                        {!paused && (
                            <div className="flex items-center justify-end gap-2">
                                <Label htmlFor={`${ids}-until`} className="text-sm text-muted-foreground">Ou jusqu&apos;au</Label>
                                <Input id={`${ids}-until`} type="datetime-local" className="w-[220px]" value={date}
                                       min={localInput(new Date(now))} onChange={e => setDate(e.target.value)} disabled={disabled}/>
                                <Button variant="outline" disabled={disabled || !date || new Date(date).getTime() <= now}
                                        onClick={() => void save({reinforcementPausedUntil: new Date(date).toISOString()})}>
                                    Mettre en pause
                                </Button>
                            </div>
                        )}
                    </div>
                )}
            </CardContent>
        </Card>
    );
}
