'use client';

import {useState} from 'react';
import {format} from 'date-fns';
import {Ban, Check, LogOut, RotateCcw, Trash2, X} from 'lucide-react';
import {
    AlertDialog,
    AlertDialogAction,
    AlertDialogCancel,
    AlertDialogContent,
    AlertDialogDescription,
    AlertDialogFooter,
    AlertDialogHeader,
    AlertDialogTitle,
    Button,
    Label,
    Textarea,
} from '@/components/ui';
import {cn} from '@/lib/utils';
import type {EventData, EventRoleSlot} from '@/lib/interface';
import {canActOnOthers, eventDeadline, slotLabel, staffing, STAFFING_DOT} from '@/lib/planning';

/** The status pill of a permanence: target reached, below it, a slot with nobody */
const STAFFING_PILL = {
    full: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300",
    partial: "bg-orange-100 text-orange-800 dark:bg-orange-950/60 dark:text-orange-300",
    empty: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
} as const;
import {EditEventDialog} from '@/components/planning/edit-event-dialog';
import {AddMember} from '@/components/planning/add-member';
import type {PlanningActions} from '@/components/planning/use-planning-actions';

type Registration = EventRoleSlot['registrations'][number];

export type PlanningViewer = {
    id?: string;
    roles: string[];
    can: (permission: string) => boolean;
};

type Confirm = {
    title: string;
    description: string;
    /** Asks for an optional reason, passed to `run` (cancelling a permanence). */
    reason?: boolean;
    action: string;
    destructive?: boolean;
    run: (reason: string) => void;
};

/** A small round icon button beside a name. */
function ChipAction({label, onClick, tone, disabled, children}: {
    label: string;
    onClick: () => void;
    tone: 'accept' | 'danger';
    disabled?: boolean;
    children: React.ReactNode;
}) {
    return (
        <button type="button" onClick={onClick} disabled={disabled} aria-label={label} title={label}
                className={cn(
                    "inline-flex size-5 items-center justify-center rounded-full transition-colors disabled:opacity-50",
                    "focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
                    tone === 'accept'
                        ? "text-green-700 hover:bg-green-100 dark:text-green-400 dark:hover:bg-green-950"
                        : "text-red-600 hover:bg-red-100 dark:text-red-400 dark:hover:bg-red-950",
                )}>
            {children}
        </button>
    );
}

/**
 * One permanence of the week: its slots with who is on each, my own action on every slot, and,
 * for managers, the requests to answer, people to add or remove, and editing the permanence.
 */
export function PermanenceCard({event, viewer, roles, actions, now, onChanged}: {
    event: EventData;
    viewer: PlanningViewer;
    /** Roles that can be chosen for a slot when editing the permanence. */
    roles: { id: string, name: string }[];
    actions: PlanningActions;
    /** When the week was loaded: decides "deadline passed" and "over". */
    now: number;
    onChanged: () => void;
}) {
    const [confirm, setConfirm] = useState<Confirm | null>(null);
    const [reason, setReason] = useState('');
    const {id: me, can} = viewer;
    const start = new Date(event.start);
    const end = new Date(event.end);
    const over = end.getTime() < now;
    const cancelled = !!event.cancelledAt;
    const registered = new Set(event.roleSlots.flatMap(s => (s.registrations ?? []).map(r => r.userId))).size;
    /** Who hears of cancelling, restoring or deleting it. */
    const told = registered === 0 ? '' : registered === 1
        ? ' 1 bénévole inscrit·e sera prévenu·e.'
        : ` ${registered} bénévoles inscrit·e·s seront prévenu·e·s.`;
    const afterDeadline = now > eventDeadline(event).getTime();
    const state = staffing(event);
    const busy = actions.busy;

    const slotActions = (slot: EventRoleSlot) => {
        const name = slotLabel(slot, start, end);
        const mine = slot.registrations.find(r => r.userId === me);
        const managesJoin = canActOnOthers(can, viewer.roles, slot.role, 'register');
        const loading = busy === slot.id;

        // Cancelled: nobody joins it, managers may still remove people (#329)
        if (over || cancelled) return null;

        let own: React.ReactNode = null;
        if (mine?.status === 'pending') {
            own = (
                <Button size="sm" variant="outline" disabled={loading}
                        onClick={() => actions.unregister(event.id, slot.id)}>
                    Annuler ma demande
                </Button>
            );
        } else if (mine?.withdrawalRequested) {
            own = (
                <Button size="sm" variant="outline" disabled={busy === mine.id}
                        onClick={() => actions.answerLeave(mine.id, 'cancel')}>
                    Rester inscrit·e
                </Button>
            );
        } else if (mine && can('permanence.unregister')) {
            // After the deadline leaving is a request for everyone, managers included
            const request = afterDeadline;
            own = (
                <Button size="sm" variant="ghost" disabled={loading}
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => setConfirm(request ? {
                            title: "Demander à vous désinscrire ?",
                            description: `Les inscriptions de cette semaine sont closes : un·e référent·e doit accepter. ` +
                                `Vous restez inscrit·e sur « ${name} » jusque-là.`,
                            action: "Envoyer la demande",
                            run: () => actions.unregister(event.id, slot.id),
                        } : {
                            title: "Vous désinscrire ?",
                            description: `Vous ne serez plus sur « ${name} ».`,
                            action: "Me désinscrire",
                            destructive: true,
                            run: () => actions.unregister(event.id, slot.id),
                        })}>
                    <LogOut aria-hidden/> {request ? "Demander à me retirer" : "Me désinscrire"}
                </Button>
            );
        } else if (!mine && viewer.roles.includes(slot.role) && can('permanence.register')) {
            own = (
                // Open whatever the count: the number is a target, more people are welcome
                <Button size="sm" disabled={loading}
                        variant={afterDeadline ? 'outline' : 'default'}
                        title={afterDeadline ? "Inscriptions closes : un·e référent·e validera votre demande." : undefined}
                        onClick={() => actions.register(event.id, slot.id)}>
                    {afterDeadline ? "Demander à m'inscrire" : "M'inscrire"}
                </Button>
            );
        }

        return (
            <div className="flex flex-wrap items-center gap-1 @md:shrink-0">
                {managesJoin && (
                    <AddMember eventId={event.id} slotId={slot.id} slotName={name} disabled={loading}
                               onAdd={(id, userName) => actions.register(event.id, slot.id, {id, name: userName})}/>
                )}
                {own}
            </div>
        );
    };

    const person = (slot: EventRoleSlot, reg: Registration) => {
        const name = reg.userId === me ? 'Vous' : reg.user?.name || 'Bénévole';
        const pending = reg.status === 'pending';
        const leaving = !!reg.withdrawalRequested;
        const managesJoin = canActOnOthers(can, viewer.roles, slot.role, 'register');
        const managesLeave = canActOnOthers(can, viewer.roles, slot.role, 'unregister');
        const regBusy = busy === reg.id || busy === `${slot.id}:${reg.userId}`;
        const who = reg.user?.name || 'cette personne';

        return (
            <li key={reg.id}
                className={cn(
                    "inline-flex items-center gap-1 rounded-full border py-0.5 pl-2.5 text-xs",
                    pending ? "border-dashed border-orange-400 text-orange-800 dark:text-orange-300"
                        : leaving ? "border-orange-400 bg-orange-50 text-orange-900 dark:bg-orange-950/40 dark:text-orange-200"
                            : reg.userId === me ? "border-primary/40 bg-primary/10 font-medium" : "bg-muted/60",
                    (over || !(pending ? managesJoin : managesLeave)) && "pr-2.5",
                    !over && (pending ? managesJoin : managesLeave) && "pr-1",
                )}>
                <span>{name}</span>
                {pending && <span className="text-[10px] opacity-80">· demande</span>}
                {leaving && <span className="text-[10px] opacity-80">· veut se retirer</span>}
                {!over && pending && managesJoin && (
                    <>
                        <ChipAction label={`Accepter ${who}`} tone="accept" disabled={regBusy}
                                    onClick={() => actions.answerJoin(reg.id, true)}><Check className="size-3.5"/></ChipAction>
                        <ChipAction label={`Refuser ${who}`} tone="danger" disabled={regBusy}
                                    onClick={() => actions.answerJoin(reg.id, false)}><X className="size-3.5"/></ChipAction>
                    </>
                )}
                {/* Someone else answers my own request (admins excepted) */}
                {!over && leaving && managesLeave && (reg.userId !== me || can('admin.sudo')) && (
                    <>
                        <ChipAction label={`Accepter que ${who} se retire`} tone="accept" disabled={regBusy}
                                    onClick={() => actions.answerLeave(reg.id, 'approve')}><Check className="size-3.5"/></ChipAction>
                        <ChipAction label={`Garder ${who} inscrit·e`} tone="danger" disabled={regBusy}
                                    onClick={() => actions.answerLeave(reg.id, 'refuse')}><X className="size-3.5"/></ChipAction>
                    </>
                )}
                {!over && !pending && !leaving && managesLeave && reg.userId !== me && (
                    <ChipAction label={`Retirer ${who}`} tone="danger" disabled={regBusy}
                                onClick={() => setConfirm({
                                    title: `Retirer ${who} ?`,
                                    description: `Son inscription sur « ${slotLabel(slot, start, end)} » sera supprimée.`,
                                    action: "Retirer",
                                    destructive: true,
                                    run: () => actions.unregister(event.id, slot.id, {id: reg.userId, name: who}),
                                })}><X className="size-3.5"/></ChipAction>
                )}
            </li>
        );
    };

    return (
        // A container: its slots lay out from the card's own width (a narrow column of the week too)
        <article className={cn("@container rounded-2xl border bg-card", (over || cancelled) && "opacity-70",
            cancelled && "border-dashed")}
                 aria-label={`${event.title}, ${format(start, 'HH:mm')} à ${format(end, 'HH:mm')}${cancelled ? ', annulée' : ''}`}>
            {/*
              Laid out from the card's own width, not the screen's:
              - a narrow column of the week: the hours alone on the first row, the title and the
                actions on the second, the state on the third;
              - a wide card (a day): hours, title and actions on one row, the state under them.
              Nothing overlaps: the title is the one thing that gives way (cut with "…").
            */}
            <header className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-1.5 border-b px-3 py-3 @xs:px-4 @sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                <p className={cn("col-span-2 row-start-1 whitespace-nowrap font-semibold tabular-nums @sm:col-span-1",
                    cancelled && "line-through decoration-2")}>
                    {format(start, "HH'h'mm")} – {format(end, "HH'h'mm")}
                </p>
                <p className="col-start-1 row-start-2 min-w-0 truncate text-muted-foreground @sm:col-start-2 @sm:row-start-1"
                   title={event.title}>
                    {event.title}
                </p>
                <div className="col-span-2 row-start-3 mt-1 flex @sm:col-span-3 @sm:row-start-2">
                    {cancelled ? (
                        <span className="inline-flex items-center gap-1 rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-950/60 dark:text-red-300">
                            <Ban aria-hidden className="size-3"/> Annulée
                        </span>
                    ) : over ? (
                        <span className="rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">Terminée</span>
                    ) : (
                        <span className={cn("inline-flex items-start gap-1.5 rounded-xl px-2 py-0.5 text-xs font-medium leading-5", STAFFING_PILL[state.tone])}>
                            <span aria-hidden className={cn("mt-[7px] size-1.5 shrink-0 rounded-full", STAFFING_DOT[state.tone])}/>
                            <span className="first-letter:uppercase">{state.label}</span>
                        </span>
                    )}
                </div>
                {!over && (can('permanence.open') || can('permanence.close')) && (
                    <div className="col-start-2 row-start-2 -my-1 -mr-1.5 flex shrink-0 items-center @sm:col-start-3 @sm:row-start-1 [&>button[aria-label]]:size-8">
                        {can('permanence.open') && !cancelled && <EditEventDialog event={event} roles={roles} onSaved={onChanged}/>}
                        {can('permanence.close') && (cancelled ? (
                            <Button variant="ghost" size="sm" disabled={busy === event.id}
                                    title="Rétablir la permanence, avec ses inscriptions"
                                    onClick={() => setConfirm({
                                        title: "Rétablir cette permanence ?",
                                        description: `Elle reprend avec ses inscriptions et s'ouvrira comme prévu.${told}`,
                                        action: "Rétablir",
                                        run: () => actions.restoreEvent(event.id),
                                    })}>
                                <RotateCcw aria-hidden/> Rétablir
                            </Button>
                        ) : (
                            <Button variant="ghost" size="icon" aria-label="Annuler la permanence" title="Annuler la permanence sans la supprimer"
                                    className="text-muted-foreground hover:bg-orange-50 hover:text-orange-700 dark:hover:bg-orange-950"
                                    disabled={busy === event.id}
                                    onClick={() => setConfirm({
                                        title: "Annuler cette permanence ?",
                                        description: `Elle reste au planning, marquée annulée : plus d'inscription, elle ne s'ouvrira pas. ` +
                                            `Vous pourrez la rétablir.${told}`,
                                        action: "Annuler la permanence",
                                        destructive: true,
                                        reason: true,
                                        run: motive => actions.cancelEvent(event.id, motive),
                                    })}>
                                <Ban className="h-4 w-4"/>
                            </Button>
                        ))}
                        {can('permanence.close') && (
                            <Button variant="ghost" size="icon" aria-label="Supprimer la permanence" title="Supprimer la permanence"
                                    className="text-muted-foreground hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950"
                                    disabled={busy === event.id}
                                    onClick={() => setConfirm({
                                        title: "Supprimer cette permanence ?",
                                        description: `La permanence et toutes ses inscriptions seront supprimées. C'est irréversible.${told}`,
                                        action: "Supprimer",
                                        destructive: true,
                                        run: () => actions.deleteEvent(event.id),
                                    })}>
                                <Trash2 className="h-4 w-4"/>
                            </Button>
                        )}
                    </div>
                )}
            </header>
            {cancelled && event.cancelReason && (
                <p className="border-b px-3 py-2 text-sm text-muted-foreground @xs:px-4">
                    <span className="font-medium text-foreground">Motif :</span> {event.cancelReason}
                </p>
            )}

            <ul className="divide-y">
                {event.roleSlots.map(slot => {
                    const people = slot.registrations ?? [];
                    const filled = Math.min(1, slot.goalCount ? slot.registrationsCount / slot.goalCount : 1);
                    return (
                        <li key={slot.id} className="flex flex-col gap-2 px-3 py-3 @xs:px-4 @md:flex-row @md:items-start @md:justify-between">
                            <div className="min-w-0 flex-1 space-y-2">
                                <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
                                    <span className="font-medium">{slotLabel(slot, start, end)}</span>
                                    {/* How close to its target the slot is (more is welcome) */}
                                    <span className="flex items-center gap-2">
                                        <span aria-hidden className="h-1.5 w-16 overflow-hidden rounded-full bg-foreground/10">
                                            <span className={cn("block h-full rounded-full", filled >= 1 ? "bg-green-600" : slot.registrationsCount ? "bg-orange-500" : "bg-red-500")}
                                                  style={{width: `${Math.max(filled, 0.04) * 100}%`}}/>
                                        </span>
                                        <span className={cn("text-xs tabular-nums",
                                            slot.registrationsCount >= slot.goalCount ? "text-green-700 dark:text-green-400" : "text-muted-foreground")}>
                                            {slot.registrationsCount}/{slot.goalCount}
                                            <span className="sr-only"> inscrits, objectif {slot.goalCount}</span>
                                        </span>
                                    </span>
                                </div>
                                {people.length > 0 ? (
                                    <ul className="flex flex-wrap gap-1.5">{people.map(reg => person(slot, reg))}</ul>
                                ) : (
                                    <p className="text-xs text-muted-foreground">Personne pour l&apos;instant</p>
                                )}
                            </div>
                            {slotActions(slot)}
                        </li>
                    );
                })}
            </ul>

            <AlertDialog open={!!confirm} onOpenChange={open => { if (!open) { setConfirm(null); setReason(''); } }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
                        <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    {confirm?.reason && (
                        <div className="space-y-1">
                            <Label htmlFor={`cancel-reason-${event.id}`}>Motif (facultatif)</Label>
                            <Textarea id={`cancel-reason-${event.id}`} value={reason} maxLength={500} rows={2}
                                      placeholder="Par exemple : pas assez de bénévoles disponibles"
                                      onChange={e => setReason(e.target.value)}/>
                            <p className="text-xs text-muted-foreground">Envoyé aux bénévoles inscrit·e·s et affiché au planning.</p>
                        </div>
                    )}
                    <AlertDialogFooter>
                        <AlertDialogCancel>{confirm?.reason ? 'Retour' : 'Annuler'}</AlertDialogCancel>
                        <AlertDialogAction className={cn(confirm?.destructive && "bg-red-600 hover:bg-red-700")}
                                           onClick={() => { confirm?.run(reason); setConfirm(null); setReason(''); }}>
                            {confirm?.action}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </article>
    );
}
