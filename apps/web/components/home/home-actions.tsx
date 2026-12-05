"use client";

import {useRouter} from "next/navigation";
import {LogOut, UserPlus} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {usePlanningActions} from "@/components/planning/use-planning-actions";

/**
 * The home's quick actions on the planning: the same API calls as the planning (and so the same
 * permission checks and deadline rules), then the page is read again.
 */
function useHomeActions() {
    const router = useRouter();
    return usePlanningActions(() => router.refresh());
}

/** Join a slot where help is needed: straight away before the deadline, as a request after it. */
export function RegisterButton({eventId, slotId, afterDeadline, role}: {
    eventId: string;
    slotId: string;
    afterDeadline: boolean;
    /** Said when the permanence has several slots open to them */
    role?: string;
}) {
    const actions = useHomeActions();
    const label = afterDeadline ? "Demander à m'inscrire" : "M'inscrire";
    return (
        // Never wider than its row: a long role name goes on a second line, its hours kept in view
        <Button size="sm" variant={afterDeadline ? "outline" : "default"} disabled={actions.busy === slotId}
                className="h-auto min-h-8 min-w-0 max-w-full whitespace-normal py-1.5 text-left"
                title={afterDeadline ? "Inscriptions closes : un·e référent·e validera votre demande." : undefined}
                onClick={() => actions.register(eventId, slotId)}>
            <UserPlus aria-hidden/> <span className="min-w-0">{label}{role ? ` · ${role}` : ""}</span>
        </Button>
    );
}

/**
 * Leave one of their permanences, after a confirmation. A request not accepted yet is withdrawn;
 * past the deadline leaving is a request; a request to leave already sent can be taken back.
 */
export function ShiftActions({eventId, slotId, registrationId, status, withdrawal, afterDeadline, label}: {
    eventId: string;
    slotId: string;
    registrationId: string;
    status: "confirmed" | "pending";
    withdrawal: boolean;
    afterDeadline: boolean;
    /** "Mercredi 9 décembre · 20:00 – 23:00", for the confirmation */
    label: string;
}) {
    const actions = useHomeActions();
    const [confirm, dialog] = useConfirm();

    if (withdrawal) {
        return (
            <Button size="sm" variant="outline" disabled={actions.busy === registrationId}
                    onClick={() => actions.answerLeave(registrationId, "cancel")}>
                Rester inscrit·e
            </Button>
        );
    }

    const pending = status === "pending";
    const request = !pending && afterDeadline;
    const leave = async () => {
        const ok = await confirm(pending ? {
            title: "Annuler votre demande d'inscription ?",
            description: `Votre demande pour la permanence du ${label} sera retirée.`,
            action: "Annuler ma demande",
            cancel: "Garder ma demande",
        } : request ? {
            title: "Demander à vous désinscrire ?",
            description: `Les inscriptions de cette semaine sont closes : un·e référent·e doit accepter. ` +
                `Vous restez inscrit·e sur la permanence du ${label} jusque-là.`,
            action: "Envoyer la demande",
        } : {
            title: "Vous désinscrire ?",
            description: `Vous ne serez plus inscrit·e sur la permanence du ${label}.`,
            action: "Me désinscrire",
            destructive: true,
        });
        if (ok) await actions.unregister(eventId, slotId);
    };

    return (
        <>
            <Button size="sm" variant="ghost" disabled={actions.busy === slotId}
                    className="text-muted-foreground hover:text-destructive" onClick={leave}>
                <LogOut aria-hidden/> {pending ? "Annuler ma demande" : request ? "Demander à me retirer" : "Me désinscrire"}
            </Button>
            {dialog}
        </>
    );
}
