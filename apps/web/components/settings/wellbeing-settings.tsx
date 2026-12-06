"use client";

import {useEffect, useId, useState} from "react";
import {toast} from "sonner";
import {Moon} from "lucide-react";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Label} from "@/components/ui/label";
import {Switch} from "@/components/ui/switch";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {apiFetch} from "@/lib/api";
import {PREFERENCES_CHANGED_EVENT} from "@/lib/desktop";
import {DEFAULT_PREFERENCES, type NotificationPreferences} from "@/lib/notification-rules";
import {useOwnQuiet} from "@/lib/presence-store";
import {useSession} from "@/lib/auth-client";
import {cn} from "@/lib/utils";

/** The hours offered, by half hour (the server takes quarters of an hour) */
const TIMES = Array.from({length: 48}, (_, i) => i * 30);
const timeLabel = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, "0")}h${String(minutes % 60).padStart(2, "0")}`;

const WEEKDAYS = [
    {day: 1, short: "Lun", long: "lundi"},
    {day: 2, short: "Mar", long: "mardi"},
    {day: 3, short: "Mer", long: "mercredi"},
    {day: 4, short: "Jeu", long: "jeudi"},
    {day: 5, short: "Ven", long: "vendredi"},
    {day: 6, short: "Sam", long: "samedi"},
    {day: 7, short: "Dim", long: "dimanche"},
];

const untilFormat = new Intl.DateTimeFormat("fr-FR", {weekday: "long", hour: "2-digit", minute: "2-digit"});

/** What the member sees of their own state now: theirs only, never shown to anyone else. */
function stateLine(reason: string | null, until: number | null): string {
    const end = until ? ` jusqu'à ${untilFormat.format(new Date(until))}` : "";
    switch (reason) {
        case "dnd":
            return "Ne pas déranger est activé : mentions et messages privés arrivent sans bruit.";
        case "quietHours":
            return `Heures calmes en cours${end} : mentions et messages privés arrivent sans bruit.`;
        case "dayOff":
            return `Jour de repos${end} : Solar vous laisse tranquille.`;
        case "offDuty":
            return "Pas de permanence en cours pour vous : mentions et messages privés arrivent sans bruit et restent non lus.";
        default:
            return "Vous êtes notifié·e normalement en ce moment.";
    }
}

function Row({id, label, description, children}: {id: string; label: string; description: string; children: React.ReactNode}) {
    return (
        <div className="flex items-center justify-between gap-4">
            <div className="space-y-0.5">
                <Label htmlFor={id}>{label}</Label>
                <p id={`${id}-description`} className="text-sm text-muted-foreground">{description}</p>
            </div>
            {children}
        </div>
    );
}

/**
 * Digital well-being (Paramètres › Repos): when Solar leaves the member alone. Saved with the
 * notification preferences, so the phone and the desktop app follow the same choices.
 */
export function WellbeingSettings() {
    const ids = useId();
    const {data: session} = useSession();
    const quiet = useOwnQuiet(session?.user.id ?? "");
    const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);

    useEffect(() => {
        apiFetch("/v1/notifications/preferences")
            .then(res => setPrefs(res?.success ? {...DEFAULT_PREFERENCES, ...res.preferences} : DEFAULT_PREFERENCES))
            .catch(() => {
                setPrefs(DEFAULT_PREFERENCES);
                toast.error("Impossible de charger vos préférences");
            });
    }, []);

    const save = async (changes: Partial<NotificationPreferences>) => {
        if (!prefs) return;
        const previous = prefs;
        setPrefs({...prefs, ...changes});
        try {
            const res = await apiFetch("/v1/notifications/preferences", {method: "PUT", body: JSON.stringify(changes)});
            if (!res?.success) throw new Error();
            window.dispatchEvent(new CustomEvent(PREFERENCES_CHANGED_EVENT, {detail: res.preferences}));
            toast.success("Préférences enregistrées");
        } catch {
            setPrefs(previous);
            toast.error("Impossible d'enregistrer vos préférences");
        }
    };

    const disabled = prefs === null;
    const current = prefs ?? DEFAULT_PREFERENCES;
    const toggleDay = (day: number) => {
        const days = current.daysOff.includes(day) ? current.daysOff.filter(d => d !== day) : [...current.daysOff, day].sort();
        void save({daysOff: days});
    };
    // Times saved by quarter of an hour elsewhere (the phone) stay selectable
    const timeOptions = (value: number) => (TIMES.includes(value) ? TIMES : [...TIMES, value].sort((a, b) => a - b));

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle className="flex items-center gap-2"><Moon className="size-5 text-muted-foreground" aria-hidden/>Se déconnecter</CardTitle>
                    <CardDescription>
                        Solar vous laisse tranquille quand vous n&apos;êtes pas de permanence. Les messages arrivent quand même,
                        sans bruit, et restent non lus jusqu&apos;à votre retour. Les écoutes sonnent toujours pendant vos permanences.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <p role="status" className={cn("rounded-lg border px-3 py-2 text-sm",
                        quiet.reason ? "border-primary/30 bg-primary/5" : "text-muted-foreground")}>
                        {stateLine(quiet.reason, quiet.until)}
                    </p>
                    <Row id={`${ids}-duty`} label="Notifications seulement pendant mes permanences"
                         description="En dehors de vos permanences (et de la demi-heure avant), ni son, ni notification pour les mentions et les messages privés. Le rappel de début de permanence et les appels à renfort restent actifs.">
                        <Switch id={`${ids}-duty`} aria-describedby={`${ids}-duty-description`} disabled={disabled}
                                checked={current.onDutyOnly} onCheckedChange={v => save({onDutyOnly: v})}/>
                    </Row>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Ne pas déranger programmé</CardTitle>
                    <CardDescription>
                        Chaque jour, Ne pas déranger s&apos;active tout seul sur cette plage (heure de Paris). Les autres membres vous
                        voient en Ne pas déranger. Pendant une de vos permanences, vous êtes notifié·e normalement.
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <Row id={`${ids}-quiet`} label="Heures calmes" description="Activé par défaut de 22h00 à 8h00.">
                        <Switch id={`${ids}-quiet`} aria-describedby={`${ids}-quiet-description`} disabled={disabled}
                                checked={current.quietHours} onCheckedChange={v => save({quietHours: v})}/>
                    </Row>
                    <div className="flex flex-wrap items-center gap-3">
                        <Label htmlFor={`${ids}-start`}>De</Label>
                        <Select value={String(current.quietStart)} disabled={disabled || !current.quietHours}
                                onValueChange={v => save({quietStart: Number(v)})}>
                            <SelectTrigger id={`${ids}-start`} className="w-[110px]"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                {timeOptions(current.quietStart).map(m => <SelectItem key={m} value={String(m)}>{timeLabel(m)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                        <Label htmlFor={`${ids}-end`}>à</Label>
                        <Select value={String(current.quietEnd)} disabled={disabled || !current.quietHours}
                                onValueChange={v => save({quietEnd: Number(v)})}>
                            <SelectTrigger id={`${ids}-end`} className="w-[110px]"><SelectValue/></SelectTrigger>
                            <SelectContent>
                                {timeOptions(current.quietEnd).map(m => <SelectItem key={m} value={String(m)}>{timeLabel(m)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Jours de repos</CardTitle>
                    <CardDescription>
                        Ces jours-là, Solar vous laisse tranquille toute la journée, comme en Ne pas déranger.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <div role="group" aria-label="Jours de repos" className="flex flex-wrap gap-2">
                        {WEEKDAYS.map(({day, short, long}) => {
                            const on = current.daysOff.includes(day);
                            return (
                                <button key={day} type="button" disabled={disabled} aria-pressed={on} aria-label={long}
                                        onClick={() => toggleDay(day)}
                                        className={cn("h-10 min-w-12 rounded-lg border px-3 text-sm font-medium transition-colors disabled:opacity-50",
                                            "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                                            on ? "border-primary bg-primary text-primary-foreground" : "hover:bg-muted")}>
                                    {short}
                                </button>
                            );
                        })}
                    </div>
                </CardContent>
            </Card>

            <Card>
                <CardHeader>
                    <CardTitle>Rappel bienveillant</CardTitle>
                    <CardDescription>
                        Si vous venez sur Solar tous les jours pendant deux semaines, un petit message vous invite à vous reposer,
                        une fois par mois au plus. Il n&apos;est montré qu&apos;à vous : personne d&apos;autre ne le voit ni ne sait
                        quand vous venez.
                    </CardDescription>
                </CardHeader>
                <CardContent>
                    <Row id={`${ids}-rest`} label="Me rappeler de me reposer" description="Seules les dates de vos venues sont gardées, 30 jours, pour ce rappel.">
                        <Switch id={`${ids}-rest`} aria-describedby={`${ids}-rest-description`} disabled={disabled}
                                checked={current.restReminder} onCheckedChange={v => save({restReminder: v})}/>
                    </Row>
                </CardContent>
            </Card>
        </div>
    );
}
