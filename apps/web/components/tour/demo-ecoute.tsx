"use client";

import React, {useEffect, useRef, useState} from "react";
import {Info, MessageCircleOff, NotebookPen, SendHorizontal, Sparkles, X} from "lucide-react";
import {Avatar, AvatarFallback} from "@/components/ui/avatar";
import {Button} from "@/components/ui/button";
import {Label} from "@/components/ui/label";
import {Textarea} from "@/components/ui/textarea";
import {useTour} from "@/components/tour/tour-provider";
import {cn} from "@/lib/utils";

/**
 * A demonstration écoute for the guided tour (lib/onboarding.ts): laid out like a real one
 * (components/chat.tsx), with a made-up person who answers. Nothing leaves the page: no message is
 * sent, no écoute closed, no transmission stored. It tells the tour what the volunteer did.
 */

type DemoMessage = {id: number; from: "visitor" | "me"; text: string; at: Date; reply?: boolean};

const OPENING = [
    "Bonjour… je ne sais pas trop par où commencer.",
    "Depuis quelques semaines je dors mal, et j'ai l'impression d'être seul·e avec tout ça.",
];
/** Her answers, one per message of the volunteer */
const REPLIES = [
    "Merci de me répondre. Ça me fait du bien de pouvoir en parler à quelqu'un.",
    "Oui, c'est surtout le soir, quand tout est calme, que ça tourne dans ma tête.",
    "Je crois que ça m'aide déjà un peu de l'écrire.",
];
const REPLY_AFTER_MS = 1800;
const CATEGORIES = ["Solitude", "Sommeil", "Anxiété", "Famille", "Études ou travail"];

const minutesAgo = (n: number) => new Date(Date.now() - n * 60_000);
const time = (d: Date) => d.toLocaleTimeString("fr-FR", {hour: "2-digit", minute: "2-digit"});

export function DemoEcoute() {
    const {active, stepId, start, emit} = useTour();
    const [messages, setMessages] = useState<DemoMessage[]>(() =>
        OPENING.map((text, i) => ({id: i, from: "visitor", text, at: minutesAgo(3 - i)})));
    const [draft, setDraft] = useState("");
    const [typing, setTyping] = useState(false);
    const [infoOpen, setInfoOpen] = useState(false);
    // During the tour, the panel is shown at its own step only: on a phone, it covers the écoute
    const infoShown = infoOpen && (!active || stepId === "demo-info-panel");
    const [confirmOpen, setConfirmOpen] = useState(false);
    const [closed, setClosed] = useState(false);
    const [formOpen, setFormOpen] = useState(false);
    const [sent, setSent] = useState(false);
    const replies = useRef(0);
    const listRef = useRef<HTMLDivElement>(null);
    const [openedAt] = useState(() => minutesAgo(4));
    // The écoute's age, kept up to date like a real one's
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 30_000);
        return () => clearInterval(timer);
    }, []);

    useEffect(() => {
        listRef.current?.scrollTo({top: listRef.current.scrollHeight});
    }, [messages, typing]);

    const send = (e?: React.FormEvent) => {
        e?.preventDefault();
        const text = draft.trim();
        if (!text || closed) return;
        setMessages(m => [...m, {id: m.length, from: "me", text, at: new Date()}]);
        setDraft("");
        emit("demo-sent");
        if (replies.current >= REPLIES.length) return;
        const reply = REPLIES[replies.current++];
        setTyping(true);
        window.setTimeout(() => {
            setTyping(false);
            setMessages(m => [...m, {id: m.length, from: "visitor", text: reply, at: new Date(), reply: true}]);
        }, REPLY_AFTER_MS);
    };

    const firstReply = messages.find(m => m.reply)?.id;

    return (
        <div className="flex w-full min-w-0 flex-row">
            <div className="relative flex h-svh min-w-0 flex-1 flex-col gap-4 p-3">
                {/* The écoute's toolbar, as in a real one */}
                <div className="absolute top-6 left-14 md:left-6 right-6 z-20 flex flex-row flex-wrap items-start justify-between gap-2">
                    <span className="inline-flex h-9 items-center gap-2 rounded-md border border-amber-500/40 bg-amber-50 px-3 text-sm font-medium text-amber-900 dark:bg-amber-950/40 dark:text-amber-200">
                        <Sparkles className="size-4" aria-hidden/> Écoute de démonstration
                    </span>
                    <div className="flex flex-col items-end gap-1.5">
                        <div className="flex flex-wrap justify-end gap-2">
                            {!closed ? (
                                <Button variant="destructive" data-tour="demo-close" onClick={() => setConfirmOpen(true)}>
                                    <MessageCircleOff/> Fermer l&apos;écoute
                                </Button>
                            ) : !sent && (
                                <Button variant="outline" data-tour="demo-transmission" onClick={() => setFormOpen(true)}>
                                    <NotebookPen/> Transmission
                                </Button>
                            )}
                            <Button variant="outline" size="icon" data-tour="demo-info" aria-label="Informations de l'écoute"
                                    aria-expanded={infoShown} onClick={() => setInfoOpen(!infoShown)}>
                                <Info/>
                            </Button>
                        </div>
                        <span className="rounded-md border bg-background px-2 py-0.5 text-xs text-muted-foreground">
                            Ouverte depuis {Math.max(1, Math.round((now - openedAt.getTime()) / 60_000))} min
                        </span>
                    </div>
                </div>

                {/* The conversation */}
                <div ref={listRef} className="flex flex-grow flex-col overflow-y-auto" role="log" aria-live="polite" aria-label="Messages : écoute de démonstration">
                    <div className="h-28 shrink-0"/>
                    {!active && (
                        <div role="note" className="mx-auto mb-4 flex max-w-xl flex-wrap items-center justify-center gap-2 rounded-md border border-dashed px-3 py-2 text-center text-sm text-muted-foreground">
                            Cette écoute accompagne la visite guidée : rien n&apos;y est envoyé.
                            <Button size="sm" variant="outline" onClick={start}>Faire la visite guidée</Button>
                        </div>
                    )}
                    <div data-tour="demo-messages" className="flex flex-col">
                        {messages.filter(m => m.id < OPENING.length).map(m => <DemoBubble key={m.id} message={m}/>)}
                    </div>
                    {messages.filter(m => m.id >= OPENING.length).map(m => (
                        <div key={m.id} data-tour={m.id === firstReply ? "demo-reply" : undefined}>
                            <DemoBubble message={m}/>
                        </div>
                    ))}
                    {typing && (
                        <p className="px-14 py-1 text-xs text-muted-foreground motion-safe:animate-pulse" role="status">Visiteur est en train d&apos;écrire…</p>
                    )}
                    {closed && (
                        <p role="status" className="mx-auto my-3 max-w-xl text-center text-xs text-muted-foreground">
                            {sent ? "Écoute fermée, transmission envoyée (démonstration)." : "Écoute fermée : il reste la transmission à rédiger."}
                        </p>
                    )}
                    <div className="pb-4"/>
                </div>

                {/* Writing, as in a real écoute */}
                <form onSubmit={send} className="flex items-end gap-2" data-tour="demo-input">
                    <Textarea value={draft} onChange={e => setDraft(e.target.value)} disabled={closed}
                              aria-label="Message à la personne (démonstration)"
                              placeholder={closed ? "L'écoute est fermée" : "Envoyer un message dans Écoute de démonstration"}
                              className="min-h-12 resize-none bg-background"
                              onKeyDown={e => {
                                  if (e.key === "Enter" && !e.shiftKey) send(e);
                              }}/>
                    <Button type="submit" variant="ghost" size="icon" aria-label="Envoyer le message" disabled={closed || !draft.trim()}>
                        <SendHorizontal/>
                    </Button>
                </form>

                {confirmOpen && (
                    <DemoPanel title="Fermer l'écoute ?" onClose={() => setConfirmOpen(false)}>
                        <p className="text-sm text-muted-foreground">
                            La fermeture d&apos;une écoute est irréversible. Pour simplement retourner au chat de permanence, utilisez le menu latéral.
                        </p>
                        <div className="mt-4 flex justify-end gap-2">
                            <Button variant="outline" onClick={() => setConfirmOpen(false)}>Annuler</Button>
                            <Button variant="destructive" data-tour="demo-close-confirm" onClick={() => {
                                setConfirmOpen(false);
                                setClosed(true);
                            }}>
                                Fermer l&apos;écoute
                            </Button>
                        </div>
                    </DemoPanel>
                )}

                {formOpen && (
                    <DemoTransmission onClose={() => setFormOpen(false)} onSent={() => {
                        setFormOpen(false);
                        setSent(true);
                        emit("demo-transmitted");
                    }}/>
                )}
            </div>

            {infoShown && (
                <aside data-tour="demo-info-panel" aria-label="Informations de l'écoute"
                       className="flex h-svh w-72 shrink-0 flex-col gap-3 border-l bg-background p-5 max-md:absolute max-md:right-0 max-md:z-30 max-md:shadow-xl">
                    <div className="flex items-center justify-between">
                        <h2 className="text-lg font-semibold">Écoute de démo</h2>
                        <Button variant="ghost" size="icon" aria-label="Fermer les informations" onClick={() => setInfoOpen(false)}><X/></Button>
                    </div>
                    <dl className="grid gap-3 text-sm">
                        <InfoRow label="Personne" value="Anonyme, venue par le site"/>
                        <InfoRow label="Attente avant prise en charge" value="2 min"/>
                        <InfoRow label="Ouverte à" value={time(openedAt)}/>
                        <InfoRow label="Suivie par" value="Vous"/>
                        <InfoRow label="État" value={sent ? "Fermée, transmission envoyée" : closed ? "Fermée, transmission à rédiger" : "En cours"}/>
                    </dl>
                </aside>
            )}
        </div>
    );
}

function InfoRow({label, value}: {label: string; value: string}) {
    return (
        <div>
            <dt className="text-xs text-muted-foreground">{label}</dt>
            <dd className="font-medium">{value}</dd>
        </div>
    );
}

function DemoBubble({message}: {message: DemoMessage}) {
    const visitor = message.from === "visitor";
    return (
        <div className="flex items-start gap-3 px-2 py-1.5">
            <Avatar className="h-9 w-9">
                <AvatarFallback className={cn("text-xs font-bold", visitor ? "bg-main/70 text-white" : "bg-primary text-primary-foreground")}>
                    {visitor ? "VI" : "VO"}
                </AvatarFallback>
            </Avatar>
            <div className="min-w-0">
                <p className="text-sm">
                    <span className={cn("font-semibold", !visitor && "text-primary")}>{visitor ? "Visiteur" : "Vous"}</span>
                    <span className="ml-2 text-xs text-muted-foreground">{time(message.at)}</span>
                </p>
                <p className="whitespace-pre-wrap break-words text-sm">{message.text}</p>
            </div>
        </div>
    );
}

/** A dialog of the demonstration, inside the page (the tour shows it and nothing else) */
function DemoPanel({title, onClose, children, ...rest}: {title: string; onClose: () => void; children: React.ReactNode} & React.HTMLAttributes<HTMLDivElement>) {
    return (
        <div className="absolute inset-0 z-40 flex items-center justify-center bg-black/30 p-4">
            <div role="dialog" aria-label={title} className="max-h-full w-full max-w-lg overflow-y-auto rounded-lg border bg-background p-5 shadow-xl" {...rest}>
                <div className="mb-2 flex items-start justify-between gap-2">
                    <h2 className="text-lg font-semibold">{title}</h2>
                    <Button variant="ghost" size="icon" aria-label="Fermer" onClick={onClose}><X/></Button>
                </div>
                {children}
            </div>
        </div>
    );
}

function DemoTransmission({onClose, onSent}: {onClose: () => void; onSent: () => void}) {
    const [problem, setProblem] = useState("");
    const [observations, setObservations] = useState("");
    const [info, setInfo] = useState("");
    const [categories, setCategories] = useState<string[]>([]);
    const [tried, setTried] = useState(false);
    const missing = {problem: !problem.trim(), observations: !observations.trim(), categories: categories.length === 0};

    const submit = (e: React.FormEvent) => {
        e.preventDefault();
        setTried(true);
        if (missing.problem || missing.observations || missing.categories) return;
        onSent();
    };

    return (
        <DemoPanel title="Merci de remplir la fiche de transmission" onClose={onClose} data-tour="demo-transmission-form">
            <form onSubmit={submit} className="space-y-4" noValidate>
                <Field id="demo-problem" label="Problématique de l'écoute* :" error={tried && missing.problem ? "Indiquez la problématique." : null}>
                    <Textarea id="demo-problem" value={problem} onChange={e => setProblem(e.target.value)} placeholder="Problématique..." className="resize-none"/>
                </Field>
                <Field id="demo-observations" label="Observations générales* :" error={tried && missing.observations ? "Indiquez vos observations." : null}>
                    <Textarea id="demo-observations" value={observations} onChange={e => setObservations(e.target.value)} placeholder="Observations..." className="resize-none"/>
                </Field>
                <Field id="demo-info" label="Informations supplémentaires (optionnel) :">
                    <Textarea id="demo-info" value={info} onChange={e => setInfo(e.target.value)} placeholder="Informations..." className="resize-none"/>
                </Field>
                <fieldset>
                    <legend className="mb-2 text-sm font-medium">Catégories de l&apos;écoute* :</legend>
                    <div className="flex flex-wrap gap-2">
                        {CATEGORIES.map(c => {
                            const on = categories.includes(c);
                            return (
                                <Button key={c} type="button" size="sm" variant={on ? "default" : "outline"} aria-pressed={on}
                                        onClick={() => setCategories(on ? categories.filter(x => x !== c) : [...categories, c])}>
                                    {c}
                                </Button>
                            );
                        })}
                    </div>
                    {tried && missing.categories && <p className="mt-1 text-sm text-destructive">Choisissez au moins une catégorie.</p>}
                </fieldset>
                <div className="flex justify-end gap-2">
                    <Button type="button" variant="outline" onClick={onClose}>Annuler</Button>
                    <Button type="submit">Envoyer la transmission</Button>
                </div>
            </form>
        </DemoPanel>
    );
}

function Field({id, label, error, children}: {id: string; label: string; error?: string | null; children: React.ReactNode}) {
    return (
        <div className="space-y-1.5">
            <Label htmlFor={id}>{label}</Label>
            {children}
            {error && <p className="text-sm text-destructive">{error}</p>}
        </div>
    );
}
