'use client';

import {useState} from 'react';
import {format} from 'date-fns';
import {Check, LogOut, Trash2, X} from 'lucide-react';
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
} from '@/components/ui';
import {cn} from '@/lib/utils';
import type {EventData, EventRoleSlot} from '@/lib/interface';
import {canActOnOthers, eventDeadline, slotLabel, staffing, STAFFING_DOT} from '@/lib/planning';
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
    action: string;
    destructive?: boolean;
    run: () => void;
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
    const {id: me, can} = viewer;
    const start = new Date(event.start);
    const end = new Date(event.end);
    const over = end.getTime() < now;
    const afterDeadline = now > eventDeadline(event).getTime();
    const state = staffing(event);
    const busy = actions.busy;

    const slotActions = (slot: EventRoleSlot) => {
        const name = slotLabel(slot, start, end);
        const mine = slot.registrations.find(r => r.userId === me);
        const managesJoin = canActOnOthers(can, viewer.roles, slot.role, 'register');
        const full = slot.registrationsCount >= slot.goalCount;
        const loading = busy === slot.id;

        if (over) return null;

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
                            description: `Les inscriptions de cette semaine sont closes : un·e responsable doit accepter. ` +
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
                <Button size="sm" disabled={loading || full}
                        variant={afterDeadline ? 'outline' : 'default'}
                        title={afterDeadline && !full ? "Inscriptions closes : un·e responsable validera votre demande." : undefined}
                        onClick={() => actions.register(event.id, slot.id)}>
                    {full ? 'Complet' : afterDeadline ? "Demander à m'inscrire" : "M'inscrire"}
                </Button>
            );
        }

        return (
            <div className="flex shrink-0 items-center gap-1">
                {managesJoin && (!full || can('permanence.register_other_all')) && (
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
        <article className={cn("rounded-xl border bg-card p-4 shadow-xs", over && "opacity-70")}
                 aria-label={`${event.title}, ${format(start, 'HH:mm')} à ${format(end, 'HH:mm')}`}>
            <header className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                    <p className="font-semibold tabular-nums">
                        {format(start, "HH'h'mm")} – {format(end, "HH'h'mm")}
                        <span className="ml-2 font-normal text-muted-foreground">{event.title}</span>
                    </p>
                    <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">
                        {over ? 'Terminée' : (
                            <>
                                <span aria-hidden className={cn("size-2 rounded-full", STAFFING_DOT[state.tone])}/>
                                <span className="first-letter:uppercase">{state.label}</span>
                            </>
                        )}
                    </p>
                </div>
                {!over && (can('permanence.open') || can('permanence.close')) && (
                    <div className="flex shrink-0 items-center">
                        {can('permanence.open') && <EditEventDialog event={event} roles={roles} onSaved={onChanged}/>}
                        {can('permanence.close') && (
                            <Button variant="ghost" size="icon" aria-label="Supprimer la permanence" title="Supprimer la permanence"
                                    className="text-muted-foreground hover:bg-red-50 hover:text-red-700 dark:hover:bg-red-950"
                                    disabled={busy === event.id}
                                    onClick={() => setConfirm({
                                        title: "Supprimer cette permanence ?",
                                        description: "La permanence et toutes ses inscriptions seront supprimées. C'est irréversible.",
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

            <ul className="mt-3 divide-y">
                {event.roleSlots.map(slot => {
                    const people = slot.registrations ?? [];
                    return (
                        <li key={slot.id} className="flex flex-col gap-2 py-2.5 first:pt-0 last:pb-0 sm:flex-row sm:items-start sm:justify-between">
                            <div className="min-w-0 flex-1 space-y-1.5">
                                <p className="flex items-baseline gap-2 text-sm">
                                    <span className="font-medium">{slotLabel(slot, start, end)}</span>
                                    <span className={cn("text-xs tabular-nums",
                                        slot.registrationsCount >= slot.goalCount ? "text-green-700 dark:text-green-400" : "text-muted-foreground")}>
                                        {slot.registrationsCount}/{slot.goalCount}
                                    </span>
                                </p>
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

            <AlertDialog open={!!confirm} onOpenChange={open => { if (!open) setConfirm(null); }}>
                <AlertDialogContent>
                    <AlertDialogHeader>
                        <AlertDialogTitle>{confirm?.title}</AlertDialogTitle>
                        <AlertDialogDescription>{confirm?.description}</AlertDialogDescription>
                    </AlertDialogHeader>
                    <AlertDialogFooter>
                        <AlertDialogCancel>Annuler</AlertDialogCancel>
                        <AlertDialogAction className={cn(confirm?.destructive && "bg-red-600 hover:bg-red-700")}
                                           onClick={() => { confirm?.run(); setConfirm(null); }}>
                            {confirm?.action}
                        </AlertDialogAction>
                    </AlertDialogFooter>
                </AlertDialogContent>
            </AlertDialog>
        </article>
    );
}
