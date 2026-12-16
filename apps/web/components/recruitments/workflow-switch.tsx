"use client";

import {useState} from "react";
import {useRouter} from "next/navigation";
import {toast} from "sonner";
import {Switch} from "@/components/ui/switch";
import {useConfirm} from "@/components/ui/confirm-dialog";
import {setRecruitmentWorkflow} from "@/app/actions/recruitments";

/**
 * The switch between the two ways applications go, for every recruitment: by e-mail as before,
 * or kept and handled in Solar (steps, messages, interviews, invitation).
 */
export function WorkflowSwitch({solar}: {solar: boolean}) {
    const router = useRouter();
    const [confirm, confirmDialog] = useConfirm();
    const [busy, setBusy] = useState(false);

    const toggle = async (next: boolean) => {
        if (!await confirm(next ? {
            title: "Suivre les candidatures dans Solar ?",
            description: "Les nouvelles candidatures seront gardées dans Solar et traitées par les recruteurs : étapes, messages à la personne, "
                + "entretiens et invitation. L'adresse e-mail et Discord de chaque recrutement ne recevront plus que l'annonce d'une candidature, "
                + "avec un lien vers Solar. Vérifiez les recruteurs et les étapes de chaque recrutement.",
            action: "Basculer sur Solar",
        } : {
            title: "Revenir aux candidatures par e-mail ?",
            description: "Les nouvelles candidatures repartiront par e-mail et sur Discord, avec toutes leurs réponses. "
                + "Celles déjà dans Solar y restent, mais leurs pages sont masquées jusqu'à la prochaine bascule.",
            action: "Revenir à l'e-mail",
        })) return;
        setBusy(true);
        const result = await setRecruitmentWorkflow(next);
        setBusy(false);
        if ("error" in result) toast.error(result.error);
        else {
            toast.success(next ? "Les candidatures sont maintenant suivies dans Solar" : "Les candidatures repartent par e-mail");
            router.refresh();
        }
    };

    return (
        <section className="mb-5 flex items-start gap-3 rounded-2xl border bg-card p-4">
            <Switch id="recruitment-workflow" checked={solar} disabled={busy} onCheckedChange={toggle} className="mt-0.5"/>
            <div className="min-w-0">
                <label htmlFor="recruitment-workflow" className="text-sm font-semibold">Suivi des candidatures dans Solar</label>
                <p className="text-sm text-muted-foreground">
                    {solar
                        ? "Activé : les candidatures sont gardées et traitées dans Solar (Candidatures, Entretiens)."
                        : "Désactivé : chaque candidature part par e-mail à l'adresse du recrutement, avec toutes ses réponses, et sur Discord. Rien n'est gardé dans Solar."}
                </p>
            </div>
            {confirmDialog}
        </section>
    );
}
