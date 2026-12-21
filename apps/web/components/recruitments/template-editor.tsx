"use client";

import {useState} from "react";
import {ChevronDown} from "lucide-react";
import {Textarea} from "@/components/ui/textarea";
import {cn} from "@/lib/utils";
import {type MessageTemplates, type RecruitmentStage, TEMPLATE_FIELDS} from "@/lib/recruitments";
import {STAGE_TONE} from "./stage-badge";

/** A suggestion for each kind of step, offered on an empty template. */
const SUGGESTIONS: Partial<Record<RecruitmentStage["kind"], string>> = {
    review: "Bonjour {prenom},\n\nMerci pour votre candidature « {recrutement} ». Nous la lisons attentivement et revenons vers vous très vite.\n\nL'équipe de recrutement du Trèfle 2.0",
    interview: "Bonjour {prenom},\n\nVotre candidature « {recrutement} » nous a beaucoup intéressés : nous aimerions vous rencontrer lors d'un entretien.\nChoisissez le moment qui vous convient avec le lien ci-dessous.\n\nL'équipe de recrutement du Trèfle 2.0",
    accepted: "Bonjour {prenom},\n\nNous avons le plaisir de vous annoncer que votre candidature « {recrutement} » est retenue. Bienvenue au Trèfle 2.0 !\nVous recevrez très bientôt une invitation pour créer votre compte.\n\nL'équipe de recrutement du Trèfle 2.0",
    rejected: "Bonjour {prenom},\n\nMerci pour l'intérêt que vous portez au Trèfle 2.0. Après étude, nous ne donnons pas suite à votre candidature « {recrutement} ».\nNous vous souhaitons le meilleur dans vos projets.\n\nL'équipe de recrutement du Trèfle 2.0",
};

/** One template per step (the first, « reçue », has its automatic acknowledgement). */
export function TemplateEditor({stages, templates, onChange}: {
    stages: RecruitmentStage[];
    templates: MessageTemplates;
    onChange: (templates: MessageTemplates) => void;
}) {
    const [open, setOpen] = useState<string | null>(null);
    const editable = stages.filter(s => s.kind !== "new");
    return (
        <div className="space-y-2">
            <p className="text-sm text-muted-foreground">
                À écrire tel quel : {TEMPLATE_FIELDS.map((f, i) => (
                    <span key={f.key}>{i > 0 && ", "}<code className="rounded bg-muted px-1">{`{${f.key}}`}</code> pour {f.label}</span>
                ))}. Le lien privé de la personne est ajouté à chaque e-mail.
            </p>
            <ul className="divide-y rounded-xl border">
                {editable.map(s => {
                    const text = templates[s.id] ?? "";
                    const isOpen = open === s.id;
                    return (
                        <li key={s.id}>
                            <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : s.id)}
                                    className="flex w-full items-center gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted/50">
                                <span aria-hidden className={cn("size-2.5 shrink-0 rounded-full border", STAGE_TONE[s.kind])}/>
                                <span className="min-w-0 flex-1 truncate font-medium">{s.label}</span>
                                <span className="shrink-0 text-xs text-muted-foreground">{text.trim() ? "Message prêt" : "Aucun message"}</span>
                                <ChevronDown aria-hidden className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", isOpen && "rotate-180")}/>
                            </button>
                            {isOpen && (
                                <div className="space-y-2 px-3 pb-3">
                                    <Textarea value={text} maxLength={5000} className="min-h-[160px]" aria-label={`Message type de l'étape « ${s.label} »`}
                                              placeholder="Aucun message : rien n'est proposé à cette étape."
                                              onChange={e => onChange({...templates, [s.id]: e.target.value})}/>
                                    {!text.trim() && SUGGESTIONS[s.kind] && (
                                        <button type="button" className="text-xs font-medium text-primary hover:underline"
                                                onClick={() => onChange({...templates, [s.id]: SUGGESTIONS[s.kind]!})}>
                                            Partir d&apos;un exemple
                                        </button>
                                    )}
                                </div>
                            )}
                        </li>
                    );
                })}
            </ul>
        </div>
    );
}
