"use client";

import {useEffect, useMemo, useState} from "react";
import {Loader2, MailQuestion, Send} from "lucide-react";
import {toast} from "sonner";
import {Badge} from "@/components/ui/badge";
import {Button} from "@/components/ui/button";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle, DialogTrigger} from "@/components/ui/dialog";
import {Input} from "@/components/ui/input";
import {resendInvitationsAction} from "@/app/actions/users";
import {cn} from "@/lib/utils";
import type {DisplayAccount} from "@/lib/interface";
import {duration, INVITATION_STATES, INVITATION_STEPS, invitationAdvice, invitationStep, type InvitationInfo, invitationState, type InvitationState, type NeverSignedIn} from "@/lib/invitations";

/**
 * The volunteers invited who have never signed in (Bénévoles page): whose link expired or is about
 * to, who opened it without finishing, whose e-mail did not go; and the invitation sent again.
 */

/** The action sends at most 50 in one go; fewer here, so that progress shows */
const BATCH = 10;

const LOOK: Record<InvitationState, string> = {
    failed: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
    expired: "border-red-200 bg-red-50 text-red-800 dark:border-red-900 dark:bg-red-950 dark:text-red-200",
    expiring: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-900 dark:bg-amber-950 dark:text-amber-200",
    unknown: "text-muted-foreground",
    ready: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-900 dark:bg-blue-950 dark:text-blue-200",
    pending: "border-green-200 bg-green-50 text-green-800 dark:border-green-900 dark:bg-green-950 dark:text-green-200",
};
const NEEDS_HELP: InvitationState[] = ["failed", "expired", "expiring", "unknown"];

const labelOf = (state: InvitationState) => INVITATION_STATES.find(s => s.value === state)!.label;
const when = (t: number) => new Date(t).toLocaleString("fr-FR", {day: "numeric", month: "short", hour: "2-digit", minute: "2-digit"});

/** The time, read again every minute: what is left goes down while the page stays open */
function useNow(): number {
    const [now, setNow] = useState(() => Date.now());
    useEffect(() => {
        const timer = setInterval(() => setNow(Date.now()), 60_000);
        return () => clearInterval(timer);
    }, []);
    return now;
}

/** Where someone's invitation stands, with the time left */
export function InvitationBadge({who}: {who: NeverSignedIn}) {
    const now = useNow();
    const state = invitationState(who, now);
    const left = who.invitation && (state === "pending" || state === "expiring") ? duration(who.invitation.expiresAt - now) : null;
    return (
        <Badge variant="outline" className={LOOK[state]} title={`Jamais connecté·e. ${invitationAdvice(who, now)}`} suppressHydrationWarning>
            {left ? `Invitation : reste ${left}` : labelOf(state)}
        </Badge>
    );
}

/** Sent, received, link opened, password chosen: how far they got */
function Steps({who, invitation}: {who: NeverSignedIn; invitation: InvitationInfo}) {
    const reached = invitationStep(who.hasAccess, invitation);
    const stuck = !!invitation.sendError && !who.hasAccess;
    return (
        <ol className="flex max-w-lg gap-1 py-1" aria-label="Avancement">
            {INVITATION_STEPS.map((label, i) => (
                <li key={label} className="min-w-0 flex-1" aria-current={i === reached ? "step" : undefined}>
                    <div className={cn("h-1.5 rounded-full", i > reached ? "bg-border" : stuck && i === reached ? "bg-destructive" : "bg-primary")}/>
                    <span className={cn("mt-1 block text-[11px] leading-tight", i === reached ? "font-medium" : "text-muted-foreground")}>{label}</span>
                </li>
            ))}
        </ol>
    );
}

type Invited = DisplayAccount & {neverSignedIn: NeverSignedIn};

export function InvitationsDialog({users, onSent}: {
    users: DisplayAccount[];
    onSent: (sent: Map<string, InvitationInfo>) => void;
}) {
    const now = useNow();
    const [open, setOpen] = useState(false);
    const [shown, setShown] = useState<InvitationState | "all">("all");
    const [search, setSearch] = useState("");
    /** Those being sent to */
    const [sending, setSending] = useState<Set<string>>(new Set());

    const all = useMemo(() => {
        const rank = (u: Invited) => INVITATION_STATES.findIndex(s => s.value === invitationState(u.neverSignedIn, now));
        return users.filter((u): u is Invited => !!u.neverSignedIn)
            .sort((a, b) => rank(a) - rank(b)
                || (a.neverSignedIn.invitation?.expiresAt ?? 0) - (b.neverSignedIn.invitation?.expiresAt ?? 0)
                || a.name.localeCompare(b.name, "fr"));
    }, [users, now]);
    const stateOf = (u: Invited) => invitationState(u.neverSignedIn, now);
    const counts = new Map(INVITATION_STATES.map(s => [s.value, all.filter(u => stateOf(u) === s.value).length]));
    const needHelp = all.filter(u => NEEDS_HELP.includes(stateOf(u))).length;
    // Those of before 1.2.0: a link of one hour, long expired, and no reminder until sent again
    const toRestart = all.filter(u => stateOf(u) === "unknown");
    /** Several e-mails leave at once: which of the two buttons waits for its second click */
    const [confirming, setConfirming] = useState<"restart" | "list" | null>(null);
    const text = search.trim().toLowerCase();
    const list = all.filter(u => (shown === "all" || stateOf(u) === shown)
        && (!text || u.name.toLowerCase().includes(text) || u.email.toLowerCase().includes(text)));

    const send = async (ids: string[]) => {
        setSending(new Set(ids));
        let sent = 0, failed = 0;
        try {
            for (let i = 0; i < ids.length; i += BATCH) {
                const batch = ids.slice(i, i + BATCH);
                const res = await resendInvitationsAction(batch);
                if (!("results" in res) || !res.results) {
                    failed += batch.length;
                    continue;
                }
                const ok = res.results.filter(r => !r.invitation.sendError).length;
                sent += ok;
                failed += batch.length - ok;
                onSent(new Map(res.results.map(r => [r.id, r.invitation])));
            }
        } catch {
            failed = ids.length - sent;
        } finally {
            setSending(new Set());
        }
        if (sent) toast.success(`${sent} invitation${sent > 1 ? "s" : ""} renvoyée${sent > 1 ? "s" : ""}`);
        if (failed) toast.error(`${failed} invitation${failed > 1 ? "s n'ont" : " n'a"} pas pu partir`, {
            description: "La raison est indiquée sous chaque nom. Sinon, rechargez la page : la personne s'est peut-être connectée entre-temps.",
        });
    };

    const filters = [{value: "all" as const, label: "Tous", count: all.length},
        ...INVITATION_STATES.map(s => ({...s, count: counts.get(s.value) ?? 0})).filter(s => s.count || s.value === shown)];

    return (
        <Dialog open={open} onOpenChange={next => {
            setOpen(next);
            setConfirming(null);
        }}>
            <DialogTrigger asChild>
                <Button variant="outline" className="gap-1">
                    <MailQuestion/> Invitations
                    {needHelp > 0 && (
                        <span className="rounded bg-amber-700 px-1.5 text-xs leading-5 text-white" title={`${needHelp} à aider`} suppressHydrationWarning>{needHelp}</span>
                    )}
                </Button>
            </DialogTrigger>
            <DialogContent className="sm:max-w-3xl max-h-[90vh] overflow-y-auto [&>*]:min-w-0">
                <DialogHeader>
                    <DialogTitle>Invitations</DialogTitle>
                    <DialogDescription>
                        Les personnes invitées qui ne se sont jamais connectées. Chacune reçoit un rappel 24 heures avant
                        l&apos;expiration de son lien, puis un e-mail avec la marche à suivre une fois le lien expiré.
                    </DialogDescription>
                </DialogHeader>
                {all.length === 0 ? (
                    <p className="text-sm text-muted-foreground">Tout le monde s&apos;est déjà connecté.</p>
                ) : (
                    <div className="space-y-4">
                        {toRestart.length > 0 && (
                            <div className="flex flex-wrap items-center gap-3 rounded-md border border-amber-200 bg-amber-50 p-3 text-sm dark:border-amber-900 dark:bg-amber-950">
                                <p className="min-w-0 flex-1 basis-64">
                                    {toRestart.length > 1
                                        ? <><strong>{toRestart.length} invitations</strong> datent d&apos;avant le suivi : leurs liens ne duraient qu&apos;une heure. Relancez-les pour envoyer à chaque personne un lien valable 14 jours, suivi et rappelé.</>
                                        : <><strong>1 invitation</strong> date d&apos;avant le suivi : son lien ne durait qu&apos;une heure. Relancez-la pour envoyer un lien valable 14 jours, suivi et rappelé.</>}
                                </p>
                                {confirming === "restart" && !sending.size && <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>Annuler</Button>}
                                <Button size="sm" disabled={sending.size > 0} onClick={() => {
                                    if (confirming !== "restart") return setConfirming("restart");
                                    setConfirming(null);
                                    void send(toRestart.map(u => u.id));
                                }}>
                                    {sending.size > 0 ? <Loader2 className="animate-spin"/> : <Send/>}
                                    {confirming === "restart" ? `Confirmer : envoyer ${toRestart.length} e-mail${toRestart.length > 1 ? "s" : ""}` : toRestart.length > 1 ? "Tout relancer" : "Relancer"}
                                </Button>
                            </div>
                        )}
                        <div className="flex flex-wrap gap-2" role="group" aria-label="Filtrer les invitations">
                            {filters.map(f => (
                                <Button key={f.value} size="sm" variant={shown === f.value ? "default" : "outline"} aria-pressed={shown === f.value}
                                        onClick={() => {
                                            setShown(f.value);
                                            setConfirming(null);
                                        }}>
                                    {f.label} <span className="tabular-nums opacity-70">{f.count}</span>
                                </Button>
                            ))}
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                            <Input value={search} onChange={e => {
                                setSearch(e.target.value);
                                setConfirming(null);
                            }} placeholder="Rechercher un nom ou un e-mail..."
                                   aria-label="Rechercher une invitation" className="max-w-xs"/>
                            {(shown === "expired" || shown === "failed" || shown === "unknown") && list.length > 1 && (
                                <div className="ml-auto flex flex-wrap items-center gap-2">
                                    {confirming === "list" && !sending.size && <Button variant="ghost" size="sm" onClick={() => setConfirming(null)}>Annuler</Button>}
                                    <Button size="sm" disabled={sending.size > 0} onClick={() => {
                                        if (confirming !== "list") return setConfirming("list");
                                        setConfirming(null);
                                        void send(list.map(u => u.id));
                                    }}>
                                        {sending.size > 0 ? <Loader2 className="animate-spin"/> : <Send/>}
                                        {confirming === "list" ? `Confirmer : envoyer ${list.length} e-mails` : `Renvoyer aux ${list.length}`}
                                    </Button>
                                </div>
                            )}
                        </div>
                        {list.length === 0 && <p className="text-sm text-muted-foreground">Personne ici.</p>}
                        <ul className="divide-y rounded-md border">
                            {list.map(u => {
                                const {invitation} = u.neverSignedIn;
                                return (
                                    <li key={u.id} className="flex flex-wrap items-start justify-between gap-3 p-3 text-sm">
                                        <div className="min-w-0 flex-1 basis-64 space-y-1">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span className="font-medium">{u.name}</span>
                                                <InvitationBadge who={u.neverSignedIn}/>
                                            </div>
                                            <p className="truncate text-muted-foreground">{u.email}</p>
                                            {invitation && <Steps who={u.neverSignedIn} invitation={invitation}/>}
                                            <p>{invitationAdvice(u.neverSignedIn, now)}</p>
                                            {invitation && (
                                                <p className="text-xs text-muted-foreground">
                                                    {[
                                                        `Envoyée le ${when(invitation.sentAt)}${invitation.sentCount > 1 ? ` (${invitation.sentCount} envois)` : ""}`,
                                                        `${invitation.expiresAt <= now ? "expirée" : "expire"} le ${when(invitation.expiresAt)}`,
                                                        invitation.openedAt && `lien ouvert le ${when(invitation.openedAt)}`,
                                                        invitation.reminderSentAt && `rappel le ${when(invitation.reminderSentAt)}`,
                                                        invitation.expiredNoticeSentAt && `e-mail d'expiration le ${when(invitation.expiredNoticeSentAt)}`,
                                                    ].filter(Boolean).join(" · ")}
                                                </p>
                                            )}
                                            {invitation?.sendError && <p className="text-xs text-destructive">Dernier e-mail : {invitation.sendError}</p>}
                                        </div>
                                        <Button variant="outline" size="sm" disabled={sending.size > 0} onClick={() => void send([u.id])}
                                                aria-label={`Renvoyer l'invitation à ${u.name}`}>
                                            {sending.has(u.id) ? <Loader2 className="animate-spin"/> : <Send/>} Renvoyer
                                        </Button>
                                    </li>
                                );
                            })}
                        </ul>
                    </div>
                )}
            </DialogContent>
        </Dialog>
    );
}
