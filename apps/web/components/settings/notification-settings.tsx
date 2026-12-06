"use client";

import {useEffect, useId, useState, useSyncExternalStore} from "react";
import {toast} from "sonner";
import {Card, CardContent, CardDescription, CardHeader, CardTitle} from "@/components/ui/card";
import {Label} from "@/components/ui/label";
import {Button} from "@/components/ui/button";
import {Switch} from "@/components/ui/switch";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {apiFetch} from "@/lib/api";
import {closeQuits, desktopVersion, isAutostartEnabled, isDesktop, PREFERENCES_CHANGED_EVENT, sendTestNotification, setAutostart, setCloseQuits, windowActiveCheck} from "@/lib/desktop";
import {DEFAULT_PREFERENCES, LEAD_OPTIONS, type NotificationPreferences} from "@/lib/notification-rules";
import {ReinforcementSettings} from "@/components/settings/reinforcement-settings";

function leadLabel(minutes: number) {
    return minutes === 0 ? "Au début de la permanence" : `${minutes} min avant`;
}

function SettingRow({id, label, description, children}: { id: string, label: string, description: string, children: React.ReactNode }) {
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

// Inside the desktop app or not: fixed for the page's life, false while rendering on the server
const noSubscription = () => () => undefined;

/** The volunteer's notification choices, and the desktop app's own settings when inside it. */
export function NotificationSettings() {
    const ids = useId();
    const [prefs, setPrefs] = useState<NotificationPreferences | null>(null);
    const desktop = useSyncExternalStore(noSubscription, isDesktop, () => false);
    const [version, setVersion] = useState<string | null>(null);
    const [autostart, setAutostartState] = useState<boolean | null>(null);
    /** The close button: true quits, false keeps Solar in the tray; null with an older app */
    const [quitOnClose, setQuitOnClose] = useState<boolean | null>(null);

    useEffect(() => {
        apiFetch('/v1/notifications/preferences')
            .then(res => setPrefs(res?.success ? {...DEFAULT_PREFERENCES, ...res.preferences} : DEFAULT_PREFERENCES))
            .catch(() => {
                setPrefs(DEFAULT_PREFERENCES);
                toast.error("Impossible de charger vos préférences de notification");
            });
    }, []);

    useEffect(() => {
        if (!desktop) return;
        void desktopVersion().then(setVersion);
        void isAutostartEnabled().then(setAutostartState);
        void closeQuits().then(setQuitOnClose);
    }, [desktop]);

    const save = async (changes: Partial<NotificationPreferences>) => {
        if (!prefs) return;
        const previous = prefs;
        const next = {...prefs, ...changes};
        setPrefs(next);
        try {
            const res = await apiFetch('/v1/notifications/preferences', {method: 'PUT', body: JSON.stringify(changes)});
            if (!res?.success) throw new Error();
            window.dispatchEvent(new CustomEvent(PREFERENCES_CHANGED_EVENT, {detail: res.preferences}));
            toast.success("Préférences enregistrées");
        } catch {
            setPrefs(previous);
            toast.error("Impossible d'enregistrer vos préférences");
        }
    };

    const testNotification = async () => {
        const [result, check] = await Promise.all([sendTestNotification(), windowActiveCheck()]);
        // Whether the app can tell that its window is in front (it should be, while clicking here)
        const focus = check.ok
            ? `Fenêtre détectée au premier plan : ${check.active ? "oui" : "non"}.`
            : `Détection du premier plan impossible : ${check.error}`;
        if (result.ok) {
            toast.success("Notification envoyée", {
                description: `${focus} Rien ne s'affiche ? Vérifiez les notifications et le mode Ne pas déranger dans les paramètres de votre ordinateur.`,
            });
        } else {
            toast.error("L'application n'a pas pu afficher la notification", {description: result.error});
        }
    };

    const toggleAutostart = async (enabled: boolean) => {
        setAutostartState(enabled);
        if (!await setAutostart(enabled)) {
            setAutostartState(!enabled);
            toast.error("Impossible de modifier le lancement au démarrage");
        }
    };

    const changeClose = async (quits: boolean) => {
        setQuitOnClose(quits);
        if (await setCloseQuits(quits)) {
            toast.success(quits ? "La croix fermera complètement Solar" : "La croix gardera Solar en arrière-plan");
        } else {
            setQuitOnClose(!quits);
            toast.error("Impossible de modifier ce réglage");
        }
    };

    const disabled = prefs === null;
    const current = prefs ?? DEFAULT_PREFERENCES;

    return (
        <div className="space-y-6">
            <Card>
                <CardHeader>
                    <CardTitle>Notifications</CardTitle>
                    <CardDescription>
                        {desktop
                            ? "Elles s'affichent quand la fenêtre de Solar est fermée, réduite ou derrière une autre."
                            : "Elles s'affichent dans l'application de bureau Solar, quand sa fenêtre n'est pas au premier plan. Vos choix valent pour tous vos appareils."}
                    </CardDescription>
                </CardHeader>
                <CardContent className="space-y-6">
                    <SettingRow id={`${ids}-message`} label="Messages de mes écoutes"
                                description="Un nouveau message dans une écoute qui vous est attribuée. Son contenu n'est jamais affiché.">
                        <Switch id={`${ids}-message`} aria-describedby={`${ids}-message-description`} disabled={disabled}
                                checked={current.ticketMessage} onCheckedChange={v => save({ticketMessage: v})}/>
                    </SettingRow>
                    <SettingRow id={`${ids}-direct`} label="Messages privés et mentions"
                                description="Un membre vous écrit en message privé, ou vous mentionne avec @. Seul son nom est affiché, jamais le message.">
                        <Switch id={`${ids}-direct`} aria-describedby={`${ids}-direct-description`} disabled={disabled}
                                checked={current.directMessage} onCheckedChange={v => save({directMessage: v})}/>
                    </SettingRow>
                    <SettingRow id={`${ids}-assigned`} label="Écoutes attribuées"
                                description="Une écoute vient de vous être attribuée.">
                        <Switch id={`${ids}-assigned`} aria-describedby={`${ids}-assigned-description`} disabled={disabled}
                                checked={current.ticketAssigned} onCheckedChange={v => save({ticketAssigned: v})}/>
                    </SettingRow>
                    <SettingRow id={`${ids}-opened`} label="Nouvelles écoutes en attente"
                                description="Pendant une permanence où vous êtes inscrit·e, si vous pouvez attribuer les écoutes.">
                        <Switch id={`${ids}-opened`} aria-describedby={`${ids}-opened-description`} disabled={disabled}
                                checked={current.ticketOpened} onCheckedChange={v => save({ticketOpened: v})}/>
                    </SettingRow>
                    <SettingRow id={`${ids}-permanence`} label="Début de mes permanences"
                                description="Un rappel avant une permanence à laquelle vous êtes inscrit·e.">
                        <Switch id={`${ids}-permanence`} aria-describedby={`${ids}-permanence-description`} disabled={disabled}
                                checked={current.permanenceStart} onCheckedChange={v => save({permanenceStart: v})}/>
                    </SettingRow>
                    <SettingRow id={`${ids}-lead`} label="Moment du rappel" description="Quand vous prévenir avant la permanence.">
                        <Select value={String(current.permanenceLead)} disabled={disabled || !current.permanenceStart}
                                onValueChange={v => save({permanenceLead: Number(v)})}>
                            <SelectTrigger id={`${ids}-lead`} aria-describedby={`${ids}-lead-description`} className="w-[220px]">
                                <SelectValue/>
                            </SelectTrigger>
                            <SelectContent>
                                {LEAD_OPTIONS.map(m => <SelectItem key={m} value={String(m)}>{leadLabel(m)}</SelectItem>)}
                            </SelectContent>
                        </Select>
                    </SettingRow>
                    <SettingRow id={`${ids}-transmission`} label="Transmissions à rédiger"
                                description="Sur l'application mobile : une demi-heure après la fin d'une de vos écoutes, puis le lendemain, tant que sa transmission manque.">
                        <Switch id={`${ids}-transmission`} aria-describedby={`${ids}-transmission-description`} disabled={disabled}
                                checked={current.transmissionReminder} onCheckedChange={v => save({transmissionReminder: v})}/>
                    </SettingRow>
                    <SettingRow id={`${ids}-gaps`} label="Permanences incomplètes"
                                description="Sur l'application mobile, si vous ouvrez des permanences : il manque des bénévoles à une permanence des 48 prochaines heures.">
                        <Switch id={`${ids}-gaps`} aria-describedby={`${ids}-gaps-description`} disabled={disabled}
                                checked={current.planningGaps} onCheckedChange={v => save({planningGaps: v})}/>
                    </SettingRow>
                </CardContent>
            </Card>

            <ReinforcementSettings prefs={current} disabled={disabled} save={save}/>

            {desktop && (
                <Card>
                    <CardHeader>
                        <CardTitle>Application de bureau</CardTitle>
                        <CardDescription>{version ? `Solar pour ordinateur, version ${version}.` : "Solar pour ordinateur."}</CardDescription>
                    </CardHeader>
                    <CardContent className="space-y-6">
                        <SettingRow id={`${ids}-autostart`} label="Lancer au démarrage de l'ordinateur"
                                    description="Solar s'ouvre en arrière-plan, dans la zone de notification, prêt à vous prévenir.">
                            <Switch id={`${ids}-autostart`} aria-describedby={`${ids}-autostart-description`}
                                    disabled={autostart === null} checked={!!autostart} onCheckedChange={toggleAutostart}/>
                        </SettingRow>
                        {quitOnClose !== null && (
                            <SettingRow id={`${ids}-close`} label="Bouton de fermeture (croix)"
                                        description={quitOnClose
                                            ? "La croix ferme complètement Solar : plus aucune notification jusqu'à ce que vous le rouvriez."
                                            : "La croix réduit Solar en arrière-plan, dans la zone de notification : il continue de vous prévenir."}>
                                <Select value={quitOnClose ? "quit" : "tray"} onValueChange={v => void changeClose(v === "quit")}>
                                    <SelectTrigger id={`${ids}-close`} aria-describedby={`${ids}-close-description`} className="w-[220px]">
                                        <SelectValue/>
                                    </SelectTrigger>
                                    <SelectContent>
                                        <SelectItem value="tray">Garder en arrière-plan</SelectItem>
                                        <SelectItem value="quit">Fermer complètement</SelectItem>
                                    </SelectContent>
                                </Select>
                            </SettingRow>
                        )}
                        <SettingRow id={`${ids}-test`} label="Tester les notifications"
                                    description="Affiche tout de suite une notification sur cet ordinateur.">
                            <Button id={`${ids}-test`} variant="outline" aria-describedby={`${ids}-test-description`}
                                    onClick={testNotification}>
                                Envoyer un test
                            </Button>
                        </SettingRow>
                    </CardContent>
                </Card>
            )}
        </div>
    );
}
