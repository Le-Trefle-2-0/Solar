"use client";

import {type ReactNode, useState} from "react";
import {useRouter} from "next/navigation";
import {ArrowRight, CalendarCheck, CalendarX, Check, Inbox, Loader2, Mail, MailOpen, Send, StickyNote, Trash2, Undo2, UserPlus} from "lucide-react";
import {toast} from "sonner";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {cn} from "@/lib/utils";
import {fillTemplate, type MessageTemplates, type RecruitmentStage, stageOf} from "@/lib/recruitments";
import {addApplicationNote, deleteApplication, deleteApplicationNote, moveApplication, sendApplicationMessage} from "@/app/actions/applications";
import {Select, SelectContent, SelectItem, SelectTrigger, SelectValue} from "@/components/ui/select";
import {StageBadge, STAGE_TONE} from "./stage-badge";

interface Person {
    id: string;
    name: string;
    image: string | null;
}

export interface ApplicationDetail {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    stage: string;
    createdAt: Date;
    withdrawnAt: Date | null;
    invitedAt: Date | null;
    answers: {label: string; value: string}[];
    recruitment: {id: string; title: string; stages: RecruitmentStage[]; messageTemplates: MessageTemplates; memberRole: string | null};
    interview: {id: string; startsAt: Date; durationMin: number; teamsJoinUrl: string | null; participants: {id: string; name: string}[]} | null;
    events: {
        id: string;
        kind: string;
        content: string | null;
        fromStage: string | null;
        toStage: string | null;
        createdAt: Date;
        author: Person | null;
    }[];
}

const when = (d: Date) => new Date(d).toLocaleString("fr-FR", {day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit"});

/** The lines of the history that are not notes, messages or steps. */
const EVENT_TEXT: Record<string, (author: string, content: string | null) => string> = {
    received: () => "Candidature reçue",
    withdrawn: () => "La personne a retiré sa candidature",
    booked: (_, c) => `Entretien réservé${c ? ` : ${c}` : ""}`,
    cancelled: (_, c) => `Entretien annulé${c ? ` (${c})` : ""}`,
    invited: (author) => `${author} l'a invitée dans Solar`,
};

function EventIcon({kind}: {kind: string}) {
    const Icon = {note: StickyNote, received: Inbox, message_out: Send, message_in: MailOpen, withdrawn: Undo2,
        booked: CalendarCheck, cancelled: CalendarX, invited: UserPlus}[kind] ?? ArrowRight;
    return <Icon className="h-3.5 w-3.5"/>;
}

/**
 * An application, for its recruiters: the answers as sent, its step (changed in one click, kept
 * in the history), and their notes, which the person never sees.
 */
export function ApplicationFile({application, me, canErase, interviewPanel, invitePanel}: {
    application: ApplicationDetail;
    me: string;
    canErase: boolean;
    /** The interview (step « Entretien ») */
    interviewPanel?: ReactNode;
    /** « Inviter dans Solar », once retained */
    invitePanel?: ReactNode;
}) {
    const router = useRouter();
    const [confirm, confirmDialog] = useConfirm();
    const [stage, setStage] = useState(application.stage);
    const [moving, setMoving] = useState<string | null>(null);
    const [note, setNote] = useState("");
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState("");
    const [sendingMessage, setSendingMessage] = useState(false);
    const stages = application.recruitment.stages;
    const current = stageOf(stages, stage);
    const templates = application.recruitment.messageTemplates;
    const withdrawn = !!application.withdrawnAt;
    const fill = (stageId: string) => fillTemplate(templates[stageId] ?? "", {
        firstName: application.firstName, lastName: application.lastName, recruitment: application.recruitment.title,
    });

    const sendMessage = async () => {
        if (!message.trim() || sendingMessage) return;
        if (!await confirm({
            title: `Envoyer ce message à ${application.firstName || "la personne"} ?`,
            description: "Il lui part par e-mail, et reste sur son lien privé.",
            action: "Envoyer",
        })) return;
        setSendingMessage(true);
        const result = await sendApplicationMessage(application.id, message);
        setSendingMessage(false);
        if ("error" in result) {
            toast.error(result.error);
            if (!result.error.startsWith("Message enregistré")) return;
        } else toast.success("Message envoyé");
        setMessage("");
        router.refresh();
    };

    const move = async (to: RecruitmentStage) => {
        if (to.id === stage || moving) return;
        setMoving(to.id);
        const result = await moveApplication(application.id, to.id);
        setMoving(null);
        if ("error" in result) {
            toast.error(result.error);
            return;
        }
        setStage(to.id);
        // The step's template, ready to send (or not): the person is never told without a word from someone
        if (templates[to.id] && !withdrawn && application.email && !message.trim()) {
            setMessage(fill(to.id));
            toast.success(`Candidature passée à « ${to.label} »`, {description: "Le message type de cette étape est prêt, à relire avant de l'envoyer."});
            document.getElementById("application-message")?.focus();
        } else toast.success(`Candidature passée à « ${to.label} »`);
        router.refresh();
    };

    const saveNote = async () => {
        if (!note.trim() || saving) return;
        setSaving(true);
        const result = await addApplicationNote(application.id, note);
        setSaving(false);
        if ("error" in result) {
            toast.error(result.error);
            return;
        }
        setNote("");
        router.refresh();
    };

    const removeNote = async (id: string) => {
        if (!await confirm({title: "Retirer cette note ?", action: "Retirer", destructive: true})) return;
        const result = await deleteApplicationNote(id);
        if ("error" in result) toast.error(result.error);
        else router.refresh();
    };

    const erase = async () => {
        if (!await confirm({
            title: "Effacer cette candidature ?",
            description: "Les réponses, les notes et l'historique sont effacés pour de bon. À faire, par exemple, quand la personne le demande.",
            action: "Effacer pour de bon",
            destructive: true,
        })) return;
        const result = await deleteApplication(application.id);
        if ("error" in result) {
            toast.error(result.error);
            return;
        }
        toast.success("Candidature effacée");
        router.push(`/app/recruitments/candidatures?recrutement=${application.recruitment.id}`);
    };

    return (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_22rem]">
            {confirmDialog}
            <div className="min-w-0 space-y-5">
                {withdrawn && (
                    <p role="status" className="rounded-2xl border border-destructive/30 bg-destructive/5 px-4 py-3 text-sm">
                        <strong>Candidature retirée</strong> par la personne le {when(application.withdrawnAt!)}. Elle ne reçoit plus de message.
                    </p>
                )}
                {/* The step: where the application is, and where it can go */}
                <section aria-labelledby="application-stage" className="rounded-2xl border bg-card p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                        <h2 id="application-stage" className="text-sm font-semibold">Étape</h2>
                        <StageBadge label={current.label} kind={current.kind}/>
                    </div>
                    <div role="group" aria-label="Passer la candidature à l'étape" className="mt-3 flex flex-wrap gap-1.5">
                        {stages.map(s => {
                            const here = s.id === stage;
                            return (
                                <button key={s.id} type="button" disabled={!!moving} aria-pressed={here}
                                        onClick={() => move(s)}
                                        className={cn("inline-flex h-9 items-center gap-1.5 rounded-xl border px-3 text-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60",
                                            here ? cn(STAGE_TONE[s.kind], "font-semibold") : "bg-background text-muted-foreground hover:bg-muted hover:text-foreground")}>
                                    {moving === s.id ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden/>
                                        : here ? <Check className="h-3.5 w-3.5" aria-hidden/> : null}
                                    {s.label}
                                </button>
                            );
                        })}
                    </div>
                </section>

                {interviewPanel}
                {invitePanel}

                {/* Writing to the person: e-mailed, and kept on their private link */}
                {!withdrawn && (
                    <section aria-labelledby="application-write" className="rounded-2xl border bg-card p-4 sm:p-5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                            <h2 id="application-write" className="text-sm font-semibold">Écrire à {application.firstName || "la personne"}</h2>
                            {Object.keys(templates).length > 0 && (
                                <Select value="" onValueChange={id => setMessage(fill(id))}>
                                    <SelectTrigger className="h-8 w-56 text-xs" aria-label="Partir d'un message type">
                                        <SelectValue placeholder="Partir d'un message type"/>
                                    </SelectTrigger>
                                    <SelectContent>
                                        {stages.filter(s => templates[s.id]).map(s => (
                                            <SelectItem key={s.id} value={s.id}>Message « {s.label} »</SelectItem>
                                        ))}
                                    </SelectContent>
                                </Select>
                            )}
                        </div>
                        {application.email ? (
                            <form className="mt-3 space-y-2" onSubmit={e => { e.preventDefault(); void sendMessage(); }}>
                                <label htmlFor="application-message" className="sr-only">Message à la personne</label>
                                <Textarea id="application-message" value={message} onChange={e => setMessage(e.target.value)} maxLength={5000}
                                          placeholder="Votre message. Il part par e-mail, avec le lien où la personne vous répond."
                                          className="min-h-[120px]"/>
                                <div className="flex items-center justify-between gap-3">
                                    <p className="text-xs text-muted-foreground">Envoyé au nom de l&apos;équipe de recrutement, sans votre nom.</p>
                                    <Button type="submit" size="sm" disabled={!message.trim() || sendingMessage}>
                                        {sendingMessage ? <Loader2 className="animate-spin" aria-hidden/> : <Send aria-hidden/>} Envoyer
                                    </Button>
                                </div>
                            </form>
                        ) : (
                            <p className="mt-2 text-sm text-muted-foreground">Pas d&apos;adresse e-mail dans cette candidature.</p>
                        )}
                    </section>
                )}

                {/* The answers, as sent */}
                <section aria-labelledby="application-answers" className="rounded-2xl border bg-card">
                    <h2 id="application-answers" className="border-b px-4 py-3 text-sm font-semibold sm:px-5">Réponses</h2>
                    <dl className="divide-y">
                        {application.answers.length === 0 && <p className="px-4 py-3 text-sm text-muted-foreground sm:px-5">Aucune réponse.</p>}
                        {application.answers.map((a, i) => (
                            <div key={i} className="px-4 py-3 sm:px-5">
                                <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground">{a.label}</dt>
                                <dd className={cn("mt-1 whitespace-pre-wrap break-words text-sm", !a.value && "italic text-muted-foreground")}>
                                    {a.value || "Non renseigné"}
                                </dd>
                            </div>
                        ))}
                    </dl>
                </section>
            </div>

            <aside className="min-w-0 space-y-5">
                <section aria-label="Contact" className="rounded-2xl border bg-card p-4 text-sm">
                    {application.email ? (
                        <a href={`mailto:${application.email}`} className="flex items-center gap-2 break-all text-primary hover:underline">
                            <Mail className="h-4 w-4 shrink-0" aria-hidden/> {application.email}
                        </a>
                    ) : <p className="text-muted-foreground">Pas d&apos;adresse e-mail dans le formulaire.</p>}
                    <p className="mt-2 text-muted-foreground">Reçue le {when(application.createdAt)}</p>
                </section>

                {/* Notes and history, oldest first */}
                <section aria-labelledby="application-history" className="rounded-2xl border bg-card">
                    <div className="border-b px-4 py-3">
                        <h2 id="application-history" className="text-sm font-semibold">Historique</h2>
                        <p className="text-xs text-muted-foreground">Les échanges avec la personne, et vos notes, qu&apos;elle ne voit jamais.</p>
                    </div>
                    <ol className="space-y-3 p-4">
                        {application.events.map(e => (
                            <li key={e.id} className="flex gap-2.5 text-sm">
                                <span aria-hidden className={cn("mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full",
                                    e.kind === "note" ? "bg-amber-500/15 text-amber-700 dark:text-amber-300"
                                        : e.kind === "message_in" ? "bg-sky-500/15 text-sky-700 dark:text-sky-300"
                                            : e.kind === "message_out" ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground")}>
                                    <EventIcon kind={e.kind}/>
                                </span>
                                <div className="min-w-0 flex-1">
                                    {e.kind === "note" ? (
                                        <>
                                            <p className="text-xs text-muted-foreground">
                                                <span className="font-medium text-foreground">{e.author?.name ?? "Ancien membre"}</span> · {when(e.createdAt)}
                                            </p>
                                            <p className="mt-1 whitespace-pre-wrap break-words rounded-xl bg-muted/60 px-3 py-2">{e.content}</p>
                                            {e.author?.id === me && (
                                                <button type="button" onClick={() => removeNote(e.id)}
                                                        className="mt-1 text-xs text-muted-foreground hover:text-destructive hover:underline">
                                                    Retirer
                                                </button>
                                            )}
                                        </>
                                    ) : e.kind === "message_out" || e.kind === "message_in" ? (
                                        <>
                                            <p className="text-xs text-muted-foreground">
                                                <span className="font-medium text-foreground">
                                                    {e.kind === "message_in" ? `${application.firstName || "La personne"} a écrit` : `${e.author?.name ?? "Ancien membre"} a écrit à la personne`}
                                                </span> · {when(e.createdAt)}
                                            </p>
                                            <p className={cn("mt-1 whitespace-pre-wrap break-words rounded-xl px-3 py-2",
                                                e.kind === "message_in" ? "border border-sky-500/30 bg-sky-500/10" : "bg-primary/10")}>{e.content}</p>
                                        </>
                                    ) : e.kind !== "stage" ? (
                                        <p>
                                            {EVENT_TEXT[e.kind]?.(e.author?.name ?? "Ancien membre", e.content) ?? e.kind}
                                            <span className="text-xs text-muted-foreground"> · {when(e.createdAt)}</span>
                                        </p>
                                    ) : (
                                        <p>
                                            <span className="font-medium">{e.author?.name ?? "Ancien membre"}</span> l&apos;a passée
                                            à « {stageOf(stages, e.toStage ?? "").label} »
                                            <span className="text-xs text-muted-foreground"> · {when(e.createdAt)}</span>
                                        </p>
                                    )}
                                </div>
                            </li>
                        ))}
                    </ol>
                    <form className="space-y-2 border-t p-4" onSubmit={e => { e.preventDefault(); void saveNote(); }}>
                        <label htmlFor="application-note" className="sr-only">Ajouter une note</label>
                        <Textarea id="application-note" value={note} onChange={e => setNote(e.target.value)} maxLength={5000}
                                  placeholder="Ajouter une note pour les autres recruteurs…" className="min-h-[80px]"
                                  onKeyDown={e => {
                                      if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) {
                                          e.preventDefault();
                                          void saveNote();
                                      }
                                  }}/>
                        <div className="flex justify-end">
                            <Button type="submit" size="sm" disabled={!note.trim() || saving}>
                                {saving && <Loader2 className="animate-spin" aria-hidden/>} Ajouter la note
                            </Button>
                        </div>
                    </form>
                </section>

                {canErase && (
                    <Button variant="ghost" className="w-full text-destructive hover:text-destructive" onClick={erase}>
                        <Trash2 aria-hidden/> Effacer la candidature
                    </Button>
                )}
            </aside>
        </div>
    );
}
