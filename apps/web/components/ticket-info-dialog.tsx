"use client";

import {useCallback, useEffect, useState} from "react";
import {
    Badge,
    Button,
    Dialog,
    DialogContent,
    DialogDescription,
    DialogHeader,
    DialogTitle,
    DialogTrigger,
    Label,
    Textarea,
} from "@/components/ui";
import {Check, CircleAlert, Copy, IdCardLanyard, Info, Loader2, ScanFace, UserRoundX} from "lucide-react";
import {format} from "date-fns";
import {fr} from "date-fns/locale";
import {toast} from "sonner";
import {apiFetch} from "@/lib/api";

/**
 * "Informations" of an écoute: vigilances noted about the person in earlier écoutes,
 * volunteers who may not take them in charge (once every 30 days), their anonymity number for
 * reports, and, for managers in an emergency, their Discord id (written in the transcript). Where
 * the person comes from (website or Discord) is not shown to the volunteers.
 * For the active managers, a side bar of the écoute (#331); for its volunteer, a button that
 * opens it, so the écoute itself shows only the conversation.
 */

export type TicketInfo = {
    source: string;
    anonymityNumber: string;
    vigilances: { id: string; category: string; note: string | null; createdAt: string }[];
    ineligible: { id: string; name: string; until: string }[] | null;
    reveal: { available: boolean; allowed: boolean };
    /** Who is reading: an active manager of the permanence, or the écoute's volunteer (#333) */
    viewer?: { manager: boolean };
    /** For the active managers: the categories of a vigilance they may note (null: not allowed) */
    vigilanceCategories?: string[] | null;
};

const day = (iso: string) => format(new Date(iso), "d MMMM yyyy", {locale: fr});

function CopyButton({value, label}: { value: string; label: string }) {
    const [copied, setCopied] = useState(false);
    return (
        <Button variant="secondary" size="sm" aria-label={label}
                onClick={() => {
                    navigator.clipboard.writeText(value).then(() => {
                        setCopied(true);
                        setTimeout(() => setCopied(false), 2000);
                    }, () => toast.error("Copie impossible"));
                }}>
            {copied ? <Check/> : <Copy/>} {copied ? "Copié" : "Copier"}
        </Button>
    );
}

function Section({icon: Icon, title, children}: { icon: typeof Info; title: string; children: React.ReactNode }) {
    return (
        <section className="space-y-2">
            <h3 className="flex items-center gap-2 text-base font-semibold">
                <Icon className="size-4 text-muted-foreground" aria-hidden/> {title}
            </h3>
            {children}
        </section>
    );
}

/** An active manager notes a vigilance about the person: it follows them in their next écoutes. */
function AddVigilance({channelId, categories, onAdded}: {
    channelId: string;
    categories: string[];
    onAdded: (v: TicketInfo["vigilances"][number]) => void;
}) {
    const [open, setOpen] = useState(false);
    const [category, setCategory] = useState<string | null>(null);
    const [note, setNote] = useState("");
    const [sending, setSending] = useState(false);
    const noteRequired = category === "Autre";

    const save = async () => {
        if (!category) return;
        setSending(true);
        try {
            const res = await apiFetch(`/v1/tickets/${channelId}/vigilances`, {
                method: "POST",
                body: JSON.stringify({category, note: note.trim() || undefined}),
            });
            onAdded(res.vigilance);
            setOpen(false);
            setCategory(null);
            setNote("");
            toast.success("Vigilance notée");
        } catch {
            toast.error("La vigilance n'a pas pu être notée");
        } finally {
            setSending(false);
        }
    };

    if (!open) {
        return <Button variant="outline" size="sm" onClick={() => setOpen(true)}><CircleAlert/> Noter une vigilance</Button>;
    }
    return (
        <div className="space-y-3 rounded-md border p-3">
            <fieldset className="space-y-2">
                <legend className="text-sm font-medium">Motif</legend>
                <div className="flex flex-wrap gap-2">
                    {categories.map(c => (
                        <Button key={c} type="button" size="sm" variant={category === c ? "default" : "outline"}
                                aria-pressed={category === c} onClick={() => setCategory(c)}>
                            {c}
                        </Button>
                    ))}
                </div>
            </fieldset>
            <div className="space-y-1.5">
                <Label htmlFor="vigilance-note">Précisions{noteRequired ? "" : " (facultatif)"}</Label>
                <Textarea id="vigilance-note" value={note} maxLength={500} rows={2} onChange={e => setNote(e.target.value)}
                          placeholder="Ce qui s'est passé, pour les prochains bénévoles"/>
                <p className="text-xs text-muted-foreground">
                    Visible des bénévoles qui reçoivent cette personne dans ses prochaines écoutes, et noté dans le transcript.
                </p>
            </div>
            <div className="flex justify-end gap-2">
                <Button variant="ghost" size="sm" onClick={() => setOpen(false)} disabled={sending}>Annuler</Button>
                <Button size="sm" onClick={save} disabled={!category || (noteRequired && !note.trim()) || sending}>
                    {sending && <Loader2 className="animate-spin"/>} Noter
                </Button>
            </div>
        </div>
    );
}

/** Loads the écoute's information; null until loaded (or when `enabled` is false: not an écoute). */
export function useTicketInfo(channelId: string, enabled = true) {
    const [info, setInfo] = useState<TicketInfo | null>(null);
    const [failed, setFailed] = useState(false);

    const load = useCallback(() => apiFetch(`/v1/tickets/${channelId}/info`).then(
        (data: TicketInfo) => {
            setInfo(data);
            setFailed(false);
        },
        () => setFailed(true),
    ), [channelId]);

    // Loaded with the écoute, so the button can flag vigilances right away
    useEffect(() => {
        if (!enabled) return;
        const first = setTimeout(load, 0);
        return () => clearTimeout(first);
    }, [load, enabled]);

    return {info: enabled ? info : null, failed, load};
}

function TicketInfoContent({channelId, info, failed}: { channelId: string; info: TicketInfo | null; failed: boolean }) {
    const [revealing, setRevealing] = useState(false);
    const [reason, setReason] = useState("");
    const [sending, setSending] = useState(false);
    const [discordId, setDiscordId] = useState<string | null>(null);
    // Vigilances noted here, shown at once (the next load returns them too)
    const [added, setAdded] = useState<TicketInfo["vigilances"]>([]);

    const reveal = async () => {
        setSending(true);
        try {
            const res = await apiFetch(`/v1/tickets/${channelId}/reveal`, {method: "POST", body: JSON.stringify({reason})});
            setDiscordId(res.discordUserId);
            setRevealing(false);
            setReason("");
        } catch {
            toast.error("L'identifiant n'a pas pu être révélé");
        } finally {
            setSending(false);
        }
    };

    if (!info) {
        return failed
            ? <p className="text-sm text-destructive">Les informations n&apos;ont pas pu être chargées.</p>
            : <div className="flex justify-center py-6" role="status"><Loader2 className="size-5 animate-spin text-muted-foreground"/><span className="sr-only">Chargement…</span></div>;
    }
    return (
        <div className="space-y-6">
            <Section icon={CircleAlert} title="Vigilances">
                {info.vigilances.length + added.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Aucune vigilance pour cette personne.</p>
                ) : (
                    <ul className="space-y-2">
                        {[...added, ...info.vigilances.filter(v => !added.some(a => a.id === v.id))].map(v => (
                            <li key={v.id} className="rounded-md border border-amber-500/40 bg-amber-500/5 p-3 text-sm">
                                <div className="flex flex-wrap items-center gap-2">
                                    <Badge variant="outline" className="border-amber-600/50 text-amber-800 dark:text-amber-300">{v.category}</Badge>
                                    <span className="text-xs text-muted-foreground">le {day(v.createdAt)}</span>
                                </div>
                                {v.note && <p className="mt-1.5 whitespace-pre-line break-words">{v.note}</p>}
                            </li>
                        ))}
                    </ul>
                )}
                {info.vigilanceCategories && (
                    <AddVigilance channelId={channelId} categories={info.vigilanceCategories}
                                  onAdded={v => setAdded(list => [v, ...list])}/>
                )}
            </Section>

            {info.ineligible && (
                <Section icon={UserRoundX} title="Bénévoles inéligibles">
                    <p className="text-xs text-muted-foreground">
                        Un bénévole ne prend en charge la même personne qu&apos;une fois tous les 30 jours, à l&apos;écrit comme en vocal.
                    </p>
                    {info.ineligible.length === 0 ? (
                        <p className="text-sm text-muted-foreground">Tous les bénévoles peuvent prendre cette écoute.</p>
                    ) : (
                        <ul className="divide-y rounded-md border text-sm">
                            {info.ineligible.map(u => (
                                <li key={u.id} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 px-3 py-2">
                                    <span className="font-medium">{u.name}</span>
                                    <span className="text-xs text-muted-foreground">de nouveau possible le {day(u.until)}</span>
                                </li>
                            ))}
                        </ul>
                    )}
                </Section>
            )}

            <Section icon={IdCardLanyard} title="Identifiant">
                <div className="flex flex-wrap items-center gap-3">
                    <span className="text-sm">Numéro d&apos;anonymat</span>
                    <code className="rounded bg-muted px-2 py-1 font-mono text-sm tracking-wider">{info.anonymityNumber}</code>
                    <CopyButton value={info.anonymityNumber} label="Copier le numéro d'anonymat"/>
                </div>
                <p className="text-xs text-muted-foreground">
                    Le même pour toutes les écoutes de cette personne : à reporter dans les transmissions pour la désigner sans l&apos;identifier.
                </p>

                {/* Those who may reveal it only (referents, in an emergency): for the others, the
                    person's origin (website or Discord) is not something to show */}
                {(info.reveal.allowed || discordId) && <div className="space-y-2 pt-2">
                    <p className="text-sm">Identifiant Discord</p>
                    {discordId ? (
                        <div className="flex flex-wrap items-center gap-3">
                            <code className="rounded bg-muted px-2 py-1 font-mono text-sm">{discordId}</code>
                            <CopyButton value={discordId} label="Copier l'identifiant Discord"/>
                            <span className="text-xs text-muted-foreground">Révélation notée dans la transcription.</span>
                        </div>
                    ) : !info.reveal.available ? (
                        <p className="text-xs text-muted-foreground">
                            {info.source !== "discord"
                                ? "Écoute ouverte depuis le site : pas d'identifiant Discord."
                                : "Plus disponible : l'identifiant est effacé à la fermeture de l'écoute."}
                        </p>
                    ) : !revealing ? (
                        <Button variant="outline" size="sm" onClick={() => setRevealing(true)}>
                            <ScanFace/> Révéler
                        </Button>
                    ) : (
                        <div className="space-y-2 rounded-md border border-destructive/40 p-3">
                            <Label htmlFor="reveal-reason">Motif de l&apos;urgence</Label>
                            <Textarea id="reveal-reason" value={reason} maxLength={500} rows={3}
                                      onChange={(e) => setReason(e.target.value)}
                                      aria-describedby="reveal-reason-help"/>
                            <p id="reveal-reason-help" className="text-xs text-muted-foreground">
                                Votre nom et ce motif sont notés dans la transcription de l&apos;écoute, visibles par l&apos;équipe
                                mais jamais par la personne. 10 caractères au moins.
                            </p>
                            <div className="flex justify-end gap-2">
                                <Button variant="ghost" size="sm" onClick={() => setRevealing(false)} disabled={sending}>Annuler</Button>
                                <Button variant="destructive" size="sm" onClick={reveal}
                                        disabled={sending || reason.trim().length < 10}>
                                    {sending && <Loader2 className="animate-spin"/>} Révéler l&apos;identifiant
                                </Button>
                            </div>
                        </div>
                    )}
                </div>}
            </Section>
        </div>
    );
}

/** The volunteer's button: the information in a dialog, out of the conversation's way. */
export function TicketInfoDialog({channelId}: { channelId: string }) {
    const {info, failed, load} = useTicketInfo(channelId);
    const vigilanceCount = info?.vigilances.length ?? 0;

    return (
        <Dialog onOpenChange={(open) => open && load()}>
            <DialogTrigger asChild>
                <Button variant="outline" className="relative"
                        aria-label={vigilanceCount ? `Informations de l'écoute, ${vigilanceCount} vigilance${vigilanceCount > 1 ? "s" : ""}` : "Informations de l'écoute"}>
                    <Info/>
                    {vigilanceCount > 0 && (
                        <span className="absolute -top-1 -right-1 h-2.5 w-2.5 rounded-full bg-amber-500 ring-2 ring-background" aria-hidden/>
                    )}
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>Informations de l&apos;écoute</DialogTitle>
                    <DialogDescription>Ce que l&apos;équipe sait de la personne, sans l&apos;identifier.</DialogDescription>
                </DialogHeader>
                <TicketInfoContent channelId={channelId} info={info} failed={failed}/>
            </DialogContent>
        </Dialog>
    );
}

/** The same dialog, opened from elsewhere (« Écoutes en parallèle »'s menu): loaded when opened */
export function TicketInfoDialogOpen({channelId, open, onOpenChange, title}: { channelId: string; open: boolean; onOpenChange: (open: boolean) => void; title?: string }) {
    const {info, failed} = useTicketInfo(channelId, open);
    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="sm:max-w-xl max-h-[90vh] overflow-y-auto">
                <DialogHeader>
                    <DialogTitle>{title ?? "Informations de l'écoute"}</DialogTitle>
                    <DialogDescription>Ce que l&apos;équipe sait de la personne, sans l&apos;identifier.</DialogDescription>
                </DialogHeader>
                <TicketInfoContent channelId={channelId} info={info} failed={failed}/>
            </DialogContent>
        </Dialog>
    );
}

/** The active managers' side bar of an écoute (#331): the same information, always in view. */
export function TicketInfoPanel({channelId, info, failed, header}: {
    channelId: string;
    info: TicketInfo | null;
    failed: boolean;
    header?: React.ReactNode;
}) {
    return (
        <aside aria-label="Informations de l'écoute"
               className="hidden lg:flex flex-col h-svh w-80 shrink-0 gap-4 overflow-y-auto border-l border-l-main p-6">
            <div>
                <h2 className="text-xl font-semibold tracking-tight">Informations de l&apos;écoute</h2>
                <p className="text-sm text-muted-foreground">Ce que l&apos;équipe sait de la personne, sans l&apos;identifier.</p>
            </div>
            {header}
            <TicketInfoContent channelId={channelId} info={info} failed={failed}/>
        </aside>
    );
}
