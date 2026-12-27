'use client';

import {useState} from 'react';
import {toast} from 'sonner';
import {apiFetch} from '@/lib/api';
import {useConfirm} from '@/components/ui/confirm-dialog';
import {errorText} from "@/lib/error-text";

const post = (url: string, body: object) => apiFetch(url, {method: 'POST', body: JSON.stringify(body)});

/**
 * Every change to the planning, with its toast, then `onChanged` to reload. `busy` holds the key
 * of the action under way (a slot or a registration), so only that control shows it.
 */
export function usePlanningActions(onChanged: () => void | Promise<void>) {
    const [busy, setBusy] = useState<string | null>(null);
    const [confirm, dialog] = useConfirm();

    /**
     * Someone else beyond the weekly cap (digital well-being): the API asks first (409 over_cap);
     * once confirmed, sent again. Signing oneself up beyond it is simply refused.
     */
    async function registerOther(eventId: string, slotId: string, user: { id: string; name: string }) {
        const body = {roleSlotId: slotId, userId: user.id};
        try {
            return await post(`/v1/events/${eventId}/register`, body);
        } catch (e: any) {
            if (e?.body?.code !== 'over_cap') throw e;
            const ok = await confirm({
                title: `Inscrire ${user.name} quand même ?`,
                description: `${user.name} est déjà inscrit·e à ${e.body.count} permanence${e.body.count > 1 ? 's' : ''} cette semaine, `
                    + `le maximum fixé par l'association est de ${e.body.cap}. Pensez à son repos : n'insistez que pour combler un manque.`,
                action: "Inscrire quand même",
            });
            if (!ok) throw new Error("Inscription annulée");
            return post(`/v1/events/${eventId}/register`, {...body, confirmOverCap: true});
        }
    }

    async function run(key: string, action: () => Promise<any>, success: string | ((res: any) => string)) {
        setBusy(key);
        try {
            const res = await action();
            toast.success(typeof success === 'function' ? success(res) : success);
            await onChanged();
            return true;
        } catch (e: any) {
            toast.error(errorText(e, "L'action n'a pas abouti. Réessayez dans un instant."));
            return false;
        } finally {
            setBusy(null);
        }
    }

    return {
        busy,
        /** The confirmation asked beyond the weekly cap: render it once */
        dialog,
        /** Myself (a request after the deadline), or someone else (confirmed straight away). */
        register: (eventId: string, slotId: string, user?: { id: string; name: string }) => run(
            slotId,
            () => user ? registerOther(eventId, slotId, user) : post(`/v1/events/${eventId}/register`, {roleSlotId: slotId}),
            res => user ? `${user.name} est inscrit·e`
                : res.registration?.status === 'pending' ? "Demande envoyée aux référents" : "Vous êtes inscrit·e",
        ),
        /** Myself (a request after the deadline), or someone else. */
        unregister: (eventId: string, slotId: string, user?: { id: string; name: string }) => run(
            user ? `${slotId}:${user.id}` : slotId,
            () => post(`/v1/events/${eventId}/unregister`, {roleSlotId: slotId, ...(user ? {userId: user.id} : {})}),
            res => user ? `${user.name} a été retiré·e`
                : res.registration?.withdrawalRequested ? "Demande de désinscription envoyée" : "Vous êtes désinscrit·e",
        ),
        /** A registration request made after the deadline. */
        answerJoin: (registrationId: string, accept: boolean) => run(
            registrationId,
            () => post(`/v1/events/registrations/${registrationId}/status`, {status: accept ? 'confirmed' : 'rejected'}),
            accept ? "Inscription acceptée" : "Demande refusée",
        ),
        /** A withdrawal request: approve or refuse (manager), cancel (the volunteer). */
        answerLeave: (registrationId: string, decision: 'approve' | 'refuse' | 'cancel') => run(
            registrationId,
            () => post(`/v1/events/registrations/${registrationId}/withdrawal`, {decision}),
            decision === 'approve' ? "Désinscription acceptée"
                : decision === 'refuse' ? "Demande refusée : la personne reste inscrite" : "Demande retirée",
        ),
        /** Cancelled without being deleted, its volunteers told (#329). */
        cancelEvent: (eventId: string, reason: string) => run(
            eventId,
            () => post(`/v1/events/${eventId}/cancel`, {reason: reason.trim() || null}),
            "Permanence annulée : ses bénévoles sont prévenu·e·s",
        ),
        restoreEvent: (eventId: string) => run(
            eventId,
            () => post(`/v1/events/${eventId}/restore`, {}),
            "Permanence rétablie : ses bénévoles sont prévenu·e·s",
        ),
        deleteEvent: (eventId: string) => run(
            eventId,
            () => apiFetch(`/v1/events/${eventId}`, {method: 'DELETE'}),
            "Permanence supprimée",
        ),
    };
}

export type PlanningActions = ReturnType<typeof usePlanningActions>;
