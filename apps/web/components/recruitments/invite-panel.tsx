"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {Loader2, UserPlus} from "lucide-react";
import {Button} from "@/components/ui/button";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {inviteApplicant} from "@/app/actions/applications";

const when = (d: Date) => new Date(d).toLocaleDateString("fr-FR", {day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris"});

/** A retained person: inviting them into Solar, with the recruitment's role. */
export function InvitePanel({id, firstName, email, role, invitedAt, canInvite}: {
    id: string;
    firstName: string;
    email: string;
    role: string | null;
    invitedAt: Date | null;
    /** management.manage_accounts, and roles.manage when there is a role to give */
    canInvite: boolean;
}) {
    const router = useRouter();
    const [confirm, confirmDialog] = useConfirm();
    const [busy, setBusy] = useState(false);

    const invite = async () => {
        if (!await confirm({
            title: `Inviter ${firstName || "la personne"} dans Solar ?`,
            description: `Son compte est créé ${role ? `avec le rôle « ${role} »` : "sans rôle"}, et l'invitation part à ${email}.`,
            action: "Inviter",
        })) return;
        setBusy(true);
        const result = await inviteApplicant(id);
        setBusy(false);
        if ("error" in result) toast.error(result.error);
        else {
            toast.success("Invitation envoyée");
            router.refresh();
        }
    };

    return (
        <section aria-labelledby="application-invite" className="rounded-2xl border border-emerald-500/30 bg-emerald-500/5 p-4 sm:p-5">
            <h2 id="application-invite" className="text-sm font-semibold">Arrivée dans Solar</h2>
            {invitedAt ? (
                <p className="mt-1 text-sm">Invitée le {when(invitedAt)}{role ? `, avec le rôle « ${role} »` : ""}. Son compte se gère dans Utilisateurs.</p>
            ) : (
                <>
                    <p className="mt-1 text-sm text-muted-foreground">
                        Candidature retenue : créez son compte {role ? `avec le rôle « ${role} »` : "(sans rôle, à donner ensuite)"}.
                        Elle reçoit l&apos;invitation par e-mail, puis remplit son adhésion à sa première connexion.
                    </p>
                    <div className="mt-3 flex flex-wrap items-center gap-3">
                        <Button size="sm" onClick={invite} disabled={!canInvite || busy}>
                            {busy ? <Loader2 className="animate-spin" aria-hidden/> : <UserPlus aria-hidden/>} Inviter dans Solar
                        </Button>
                        {!canInvite && <span className="text-xs text-muted-foreground">Seule une personne qui gère les comptes peut l&apos;inviter.</span>}
                    </div>
                </>
            )}
            {confirmDialog}
        </section>
    );
}
