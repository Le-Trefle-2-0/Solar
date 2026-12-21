"use client";

import {useState} from "react";
import {toast} from "sonner";
import {CheckCircle2, Loader2} from "lucide-react";
import {Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input, Label, RadioGroup, RadioGroupItem} from "@/components/ui";
import {checkTeams, setVisio} from "@/app/actions/recruitmentSettings";
import type {Visio} from "@/lib/teams";

/**
 * Where interviews take place: Solar's own call, or a Teams meeting created at each booking in
 * the organizer's calendar (lib/teams.ts). Either way, Solar books and writes every e-mail.
 */
export function InterviewVisioSetting({initial, organizer: initialOrganizer, configured}: {
    initial: Visio;
    organizer: string | null;
    /** The Entra app's settings are on the server */
    configured: boolean;
}) {
    const [visio, setVisioValue] = useState<Visio>(initial);
    const [saved, setSaved] = useState({visio: initial, organizer: initialOrganizer ?? ""});
    const [organizer, setOrganizer] = useState(initialOrganizer ?? "");
    const [busy, setBusy] = useState<"test" | "save" | null>(null);
    const [tested, setTested] = useState<string | null>(null);
    const [error, setError] = useState<string | null>(null);

    const changed = visio !== saved.visio || (visio === "teams" && organizer.trim().toLowerCase() !== saved.organizer);

    const test = async () => {
        setBusy("test");
        setError(null);
        const result = await checkTeams(organizer);
        setBusy(null);
        if ("error" in result) setError(result.error);
        else setTested(organizer.trim().toLowerCase());
    };

    const save = async () => {
        setBusy("save");
        setError(null);
        const result = await setVisio(visio === "teams" ? {visio, organizer} : {visio});
        setBusy(null);
        if ("error" in result) {
            setError(result.error);
            return;
        }
        setSaved({visio, organizer: visio === "teams" ? organizer.trim().toLowerCase() : saved.organizer});
        toast.success(visio === "teams" ? "Les prochains entretiens auront lieu sur Teams" : "Les prochains entretiens auront lieu dans Solar");
    };

    return (
        <Card>
            <CardHeader>
                <CardTitle>Lieu des entretiens</CardTitle>
                <CardDescription>
                    Quel que soit le choix, les moments se réservent dans Solar et c&apos;est Solar qui envoie confirmations, rappels et annulations.
                    Le changement vaut pour les prochaines réservations ; un entretien déjà réservé garde son lien.
                </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
                <RadioGroup value={visio} onValueChange={v => setVisioValue(v as Visio)} aria-label="Lieu des entretiens" className="gap-1.5">
                    <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm ${visio === "solar" ? "border-primary bg-primary/5" : "hover:bg-muted/50"}`}>
                        <RadioGroupItem value="solar" className="mt-0.5"/>
                        <span>
                            <span className="block font-medium">Appel dans Solar</span>
                            <span className="block text-xs text-muted-foreground">
                                Micro et caméra, depuis le navigateur, par le serveur de l&apos;association. La personne le rejoint avec son lien privé.
                            </span>
                        </span>
                    </label>
                    <label className={`flex cursor-pointer items-start gap-3 rounded-md border p-3 text-sm ${visio === "teams" ? "border-primary bg-primary/5" : "hover:bg-muted/50"} ${configured ? "" : "opacity-60"}`}>
                        <RadioGroupItem value="teams" className="mt-0.5" disabled={!configured}/>
                        <span>
                            <span className="block font-medium">Microsoft Teams</span>
                            <span className="block text-xs text-muted-foreground">
                                À chaque réservation, Solar crée une réunion Teams dans l&apos;agenda de l&apos;organisateur, sans invité·e :
                                Microsoft n&apos;envoie rien et ne reçoit ni le nom ni l&apos;adresse de la personne. Le lien part dans les e-mails de Solar ;
                                la personne rejoint sans compte Microsoft, l&apos;équipe la fait entrer depuis la salle d&apos;attente.
                            </span>
                            {!configured && (
                                <span className="mt-1 block text-xs text-amber-700 dark:text-amber-400">
                                    Indisponible : MS_TENANT_ID, MS_CLIENT_ID et MS_CLIENT_SECRET ne sont pas définis sur le serveur.
                                </span>
                            )}
                        </span>
                    </label>
                </RadioGroup>

                {visio === "teams" && (
                    <div className="space-y-2">
                        <Label htmlFor="teams-organizer">Organisateur des réunions</Label>
                        <div className="flex flex-wrap items-center gap-2">
                            <Input id="teams-organizer" type="email" autoComplete="off" placeholder="recrutement@…" className="w-full sm:w-80"
                                   value={organizer} onChange={e => {
                                setOrganizer(e.target.value);
                                setTested(null);
                            }}/>
                            <Button variant="outline" size="sm" onClick={() => void test()} disabled={busy !== null || !organizer.trim()}>
                                {busy === "test" && <Loader2 className="animate-spin" aria-hidden/>} Tester
                            </Button>
                            {tested && tested === organizer.trim().toLowerCase() && (
                                <span className="flex items-center gap-1 text-sm text-emerald-700 dark:text-emerald-400">
                                    <CheckCircle2 className="h-4 w-4" aria-hidden/> Agenda accessible
                                </span>
                            )}
                        </div>
                        <p className="text-xs text-muted-foreground">
                            Une boîte Microsoft 365 de l&apos;association (par exemple celle du recrutement). Les réunions sont dans son agenda ;
                            l&apos;équipe les rejoint avec le lien de ses e-mails ou de la candidature dans Solar.
                        </p>
                    </div>
                )}

                {error && <p className="text-sm text-destructive" role="alert">{error}</p>}
                <Button onClick={() => void save()} disabled={!changed || busy !== null || (visio === "teams" && !organizer.trim())}>
                    {busy === "save" && <Loader2 className="animate-spin" aria-hidden/>} Enregistrer
                </Button>
            </CardContent>
        </Card>
    );
}
