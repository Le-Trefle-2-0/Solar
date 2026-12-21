"use client";

import {type ReactNode, useState} from "react";
import {useRouter} from "next/navigation";
import {Loader2, Send} from "lucide-react";
import {Button} from "@/components/ui/button";
import {Textarea} from "@/components/ui/textarea";
import {cn} from "@/lib/utils";
import type {StageKind} from "@/lib/recruitments";
import {replyToRecruiters, withdrawApplication} from "@/app/actions/candidature";
import {StageBadge} from "./stage-badge";

const when = (d: Date) => new Date(d).toLocaleString("fr-FR", {day: "numeric", month: "long", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris"});

/**
 * The person's side of their application: where it stands, the conversation with the recruiters,
 * their interview (children), and withdrawing it.
 */
export function CandidaturePortal({id, signature, firstName, recruitment, receivedAt, status, messages, children}: {
    id: string;
    signature: string;
    firstName: string;
    recruitment: string;
    receivedAt: Date;
    status: {label: string; kind: StageKind | "withdrawn"};
    messages: {id: string; mine: boolean; content: string; at: Date}[];
    /** The interview, at that step */
    children?: ReactNode;
}) {
    const router = useRouter();
    const [text, setText] = useState("");
    const [sending, setSending] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [confirmWithdraw, setConfirmWithdraw] = useState(false);
    const withdrawn = status.kind === "withdrawn";

    const send = async () => {
        if (!text.trim() || sending) return;
        setSending(true);
        setError(null);
        const result = await replyToRecruiters(id, signature, text);
        setSending(false);
        if ("error" in result) setError(result.error);
        else {
            setText("");
            router.refresh();
        }
    };

    const withdraw = async () => {
        setSending(true);
        const result = await withdrawApplication(id, signature);
        setSending(false);
        if ("error" in result) setError(result.error);
        else router.refresh();
    };

    return (
        <div className="space-y-5">
            <section className="rounded-2xl border bg-card p-5 sm:p-6">
                <p className="text-sm text-muted-foreground">Bonjour{firstName ? ` ${firstName}` : ""},</p>
                <h1 className="mt-1 text-2xl font-semibold leading-snug">Votre candidature « {recruitment} »</h1>
                <div className="mt-4 flex flex-wrap items-center gap-3 text-sm">
                    {withdrawn
                        ? <span className="inline-flex h-6 items-center rounded-full border bg-muted px-2.5 text-xs font-medium text-muted-foreground">{status.label}</span>
                        : <StageBadge label={status.label} kind={status.kind as StageKind}/>}
                    <span className="text-muted-foreground">Envoyée le {when(receivedAt)}</span>
                </div>
            </section>

            {children}

            <section aria-labelledby="candidature-messages" className="rounded-2xl border bg-card">
                <h2 id="candidature-messages" className="border-b px-5 py-3 text-sm font-semibold">Échanges avec l&apos;équipe de recrutement</h2>
                <ol className="space-y-3 p-5">
                    {messages.length === 0 && (
                        <li className="text-sm text-muted-foreground">Pas encore de message. L&apos;équipe vous écrira ici, et par e-mail.</li>
                    )}
                    {messages.map(m => (
                        <li key={m.id} className={cn("flex flex-col", m.mine ? "items-end" : "items-start")}>
                            <span className="mb-1 text-xs text-muted-foreground">{m.mine ? "Vous" : "L'équipe de recrutement"} · {when(m.at)}</span>
                            <p className={cn("max-w-[85%] whitespace-pre-wrap break-words rounded-2xl px-4 py-2.5 text-sm",
                                m.mine ? "rounded-br-md bg-primary text-primary-foreground" : "rounded-bl-md bg-muted")}>
                                {m.content}
                            </p>
                        </li>
                    ))}
                </ol>
                {!withdrawn && (
                    <form className="space-y-2 border-t p-5" onSubmit={e => { e.preventDefault(); void send(); }}>
                        <label htmlFor="candidature-reply" className="text-sm font-medium">Écrire à l&apos;équipe</label>
                        <Textarea id="candidature-reply" value={text} onChange={e => setText(e.target.value)} maxLength={5000}
                                  placeholder="Votre message…" className="min-h-[96px]"/>
                        {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
                        <div className="flex justify-end">
                            <Button type="submit" disabled={!text.trim() || sending}>
                                {sending ? <Loader2 className="animate-spin" aria-hidden/> : <Send aria-hidden/>} Envoyer
                            </Button>
                        </div>
                    </form>
                )}
            </section>

            {!withdrawn && (
                <section className="rounded-2xl border bg-card p-5 text-sm">
                    {confirmWithdraw ? (
                        <div className="space-y-3">
                            <p>Retirer votre candidature ? L&apos;équipe en est prévenue, et ne vous écrira plus à son sujet.</p>
                            <div className="flex flex-wrap gap-2">
                                <Button variant="outline" onClick={() => setConfirmWithdraw(false)}>Annuler</Button>
                                <Button variant="destructive" onClick={withdraw} disabled={sending}>Retirer ma candidature</Button>
                            </div>
                        </div>
                    ) : (
                        <button type="button" onClick={() => setConfirmWithdraw(true)}
                                className="text-muted-foreground underline-offset-4 hover:text-destructive hover:underline">
                            Retirer ma candidature
                        </button>
                    )}
                </section>
            )}
        </div>
    );
}
