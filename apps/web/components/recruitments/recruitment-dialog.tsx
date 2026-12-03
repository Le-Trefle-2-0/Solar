"use client";

import {type ReactNode, useEffect, useState} from "react";
import {Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle} from "@/components/ui/dialog";
import {Form, FormControl, FormDescription, FormField, FormItem, FormLabel, FormMessage} from "@/components/ui/form";
import {Input} from "@/components/ui/input";
import {Textarea} from "@/components/ui/textarea";
import {Button} from "@/components/ui/button";
import {useForm, useWatch} from "react-hook-form";
import {zodResolver} from "@hookform/resolvers/zod";
import {createRecruitment, getWaitingCount, updateRecruitment} from "@/app/actions/recruitments";
import {openingWarning, RecruitmentField, recruitmentSchema, RecruitmentValues, waitingLabel} from "@/lib/recruitments";
import type {ConfirmOptions} from "@/components/ui/confirm-dialog";
import type {RecruitmentRow} from "./recruitment-client";
import {toast} from "sonner";
import {Tabs, TabsContent, TabsList, TabsTrigger} from "@/components/ui/tabs";
import ReactMarkdown from "react-markdown";
import * as Icons from "lucide-react";
import {Eye, EyeOff, Loader2} from "lucide-react";
import {FIELD_TYPES, FieldManager} from "./field-manager";
import {Switch} from "@/components/ui/switch";
import {IconPicker} from "@/components/ui";
import {cn} from "@/lib/utils";

const DEFAULT_FIELDS: RecruitmentField[] = [
    {name: "firstName", label: "Prénom", type: "text", required: true, minUnit: "chars"},
    {name: "lastName", label: "Nom", type: "text", required: true, minUnit: "chars"},
    {name: "email", label: "Email", type: "email", required: true, minUnit: "chars"},
    {name: "message", label: "Message", type: "textarea", required: true, minUnit: "chars"},
];

const EMPTY: RecruitmentValues = {
    title: "",
    description: "",
    shortDescription: "",
    icon: "Users",
    contactEmail: "",
    discordWebhook: "",
    enabled: true,
    fields: DEFAULT_FIELDS,
};

interface RecruitmentDialogProps {
    open: boolean;
    onOpenChange: (open: boolean) => void;
    recruitment: RecruitmentRow | null;
    onSave: (recruitment: RecruitmentRow) => void;
    /** Asks before opening a closed recruitment, which e-mails everyone waiting (#327). */
    confirm: (options: ConfirmOptions) => Promise<boolean>;
}

/** One step of the editor: its number, title and what it is for, then its fields. */
function Step({n, title, hint, children}: {n: number; title: string; hint: string; children: ReactNode}) {
    return (
        <section aria-labelledby={`recruitment-step-${n}`} className="rounded-2xl border bg-card">
            <div className="flex items-start gap-3 border-b px-4 py-3 sm:px-5">
                <span aria-hidden className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-full bg-main/20 text-xs font-bold text-[#3b7037] dark:text-main">
                    {n}
                </span>
                <div className="min-w-0">
                    <h3 id={`recruitment-step-${n}`} className="text-sm font-semibold">{title}</h3>
                    <p className="text-sm text-muted-foreground">{hint}</p>
                </div>
            </div>
            <div className="space-y-5 p-4 sm:p-5">{children}</div>
        </section>
    );
}

/**
 * Publishing or editing a recruitment, in three steps (the announcement, the application form,
 * where applications go), with the publication and a live preview beside them on a wide screen.
 */
export function RecruitmentDialog({open, onOpenChange, recruitment, onSave, confirm}: RecruitmentDialogProps) {
    const [isSubmitting, setIsSubmitting] = useState(false);

    const form = useForm<RecruitmentValues>({
        resolver: zodResolver(recruitmentSchema),
        defaultValues: EMPTY,
    });

    useEffect(() => {
        form.reset(recruitment ? {
            title: recruitment.title,
            description: recruitment.description,
            shortDescription: (recruitment as {shortDescription?: string | null}).shortDescription || "",
            icon: recruitment.icon,
            contactEmail: recruitment.contactEmail || "",
            discordWebhook: (recruitment as {discordWebhook?: string | null}).discordWebhook || "",
            enabled: recruitment.enabled,
            fields: (recruitment.fields as unknown as RecruitmentField[]) || DEFAULT_FIELDS,
        } : EMPTY);
    }, [recruitment, form, open]);

    async function onSubmit(values: RecruitmentValues) {
        setIsSubmitting(true);
        try {
            if (recruitment && !recruitment.enabled && values.enabled) {
                const count = await getWaitingCount(recruitment.id);
                if (!await confirm({
                    title: `Ouvrir le recrutement « ${values.title} » ?`,
                    description: openingWarning(count),
                    action: "Enregistrer et ouvrir",
                })) return;
            }
            const result = recruitment ? await updateRecruitment(recruitment.id, values) : await createRecruitment(values);
            toast.success(recruitment ? "Recrutement mis à jour" : "Recrutement publié");
            onSave(result as RecruitmentRow);
            onOpenChange(false);
        } catch (error) {
            console.error(error);
            toast.error("Une erreur est survenue");
        } finally {
            setIsSubmitting(false);
        }
    }

    // What the preview shows, live
    const values = useWatch({control: form.control}) as RecruitmentValues;
    const PreviewIcon = (Icons as unknown as Record<string, Icons.LucideIcon>)[values.icon || "Users"] || Icons.Users;
    const fields = values.fields || [];
    const errorCount = Object.keys(form.formState.errors).length;

    return (
        <Dialog open={open} onOpenChange={onOpenChange}>
            <DialogContent className="flex max-h-[92vh] w-[min(96vw,1280px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-none">
                <DialogHeader className="border-b px-5 py-4 text-left sm:px-6">
                    <DialogTitle>{recruitment ? "Modifier le recrutement" : "Publier un recrutement"}</DialogTitle>
                    <DialogDescription>
                        L&apos;annonce, le formulaire que rempliront les candidats, puis où arrivent leurs candidatures.
                    </DialogDescription>
                </DialogHeader>

                <Form {...form}>
                    <form onSubmit={form.handleSubmit(onSubmit)} className="flex min-h-0 flex-1 flex-col">
                        <div className="min-h-0 flex-1 overflow-y-auto">
                            <div className="grid lg:grid-cols-[minmax(0,1fr)_22rem]">
                                <div className="space-y-5 p-4 sm:p-6">
                                    <Step n={1} title="L'annonce" hint="Ce que voient les visiteurs sur la page Devenir bénévole.">
                                        <div className="flex items-end gap-3">
                                            <FormField control={form.control} name="icon" render={({field}) => (
                                                <FormItem className="shrink-0">
                                                    <FormLabel>Icône</FormLabel>
                                                    <FormControl>
                                                        <IconPicker value={field.value || ""} onChange={field.onChange}/>
                                                    </FormControl>
                                                </FormItem>
                                            )}/>
                                            <FormField control={form.control} name="title" render={({field}) => (
                                                <FormItem className="min-w-0 flex-1">
                                                    <FormLabel>Titre</FormLabel>
                                                    <FormControl>
                                                        <Input placeholder="Bénévole écoutant·e" className="text-base font-medium" {...field}/>
                                                    </FormControl>
                                                    <FormMessage/>
                                                </FormItem>
                                            )}/>
                                        </div>

                                        <div className="space-y-2">
                                            <FormLabel htmlFor="recruitment-description">Description</FormLabel>
                                            <Tabs defaultValue="edit">
                                                <TabsList>
                                                    <TabsTrigger value="edit">Rédiger</TabsTrigger>
                                                    <TabsTrigger value="preview">Aperçu</TabsTrigger>
                                                </TabsList>
                                                <TabsContent value="edit" className="mt-2">
                                                    <FormField control={form.control} name="description" render={({field}) => (
                                                        <FormItem>
                                                            <FormControl>
                                                                <Textarea id="recruitment-description"
                                                                          placeholder="Le rôle, les missions, les prérequis, le temps demandé…"
                                                                          className="min-h-[220px]" {...field}/>
                                                            </FormControl>
                                                            <FormDescription>
                                                                Mise en forme : **gras**, *italique*, une ligne commençant par « - » pour une liste, « ## » pour un intertitre.
                                                            </FormDescription>
                                                            <FormMessage/>
                                                        </FormItem>
                                                    )}/>
                                                </TabsContent>
                                                <TabsContent value="preview"
                                                             className="prose prose-sm mt-2 min-h-[220px] max-w-none rounded-xl border bg-muted/40 p-4 dark:prose-invert">
                                                    <ReactMarkdown>{values.description || "*Aucune description*"}</ReactMarkdown>
                                                </TabsContent>
                                            </Tabs>
                                        </div>

                                        <FormField control={form.control} name="shortDescription" render={({field}) => (
                                            <FormItem>
                                                <FormLabel>Résumé pour la liste <span className="font-normal text-muted-foreground">(facultatif)</span></FormLabel>
                                                <FormControl>
                                                    <Textarea placeholder="Laissé vide, il est rédigé automatiquement à partir de la description."
                                                              className="min-h-[72px]" {...field} value={field.value || ""}/>
                                                </FormControl>
                                                <FormDescription>Deux ou trois phrases, affichées sur la page Devenir bénévole.</FormDescription>
                                                <FormMessage/>
                                            </FormItem>
                                        )}/>
                                    </Step>

                                    <Step n={2} title="Le formulaire de candidature"
                                          hint="Les questions posées aux candidats, dans cet ordre. Faites glisser une question pour la déplacer.">
                                        <FieldManager
                                            fields={fields}
                                            onChange={(val) => form.setValue("fields", val, {shouldDirty: true, shouldValidate: true})}
                                        />
                                    </Step>

                                    <Step n={3} title="Réception des candidatures" hint="Chaque candidature est envoyée par e-mail, et sur Discord si vous le souhaitez.">
                                        <FormField control={form.control} name="contactEmail" render={({field}) => (
                                            <FormItem>
                                                <FormLabel>Adresse e-mail</FormLabel>
                                                <FormControl>
                                                    <Input placeholder="contact@letrefle.org" type="email" {...field} value={field.value || ""}/>
                                                </FormControl>
                                                <FormDescription>Laissée vide : contact@letrefle.org.</FormDescription>
                                                <FormMessage/>
                                            </FormItem>
                                        )}/>
                                        <FormField control={form.control} name="discordWebhook" render={({field}) => (
                                            <FormItem>
                                                <FormLabel>Salon Discord <span className="font-normal text-muted-foreground">(facultatif)</span></FormLabel>
                                                <FormControl>
                                                    <Input placeholder="https://discord.com/api/webhooks/…" {...field} value={field.value || ""}/>
                                                </FormControl>
                                                <FormDescription>
                                                    L&apos;adresse du webhook du salon (Discord : Modifier le salon › Intégrations › Webhooks) : une copie de chaque candidature y est postée.
                                                </FormDescription>
                                                <FormMessage/>
                                            </FormItem>
                                        )}/>
                                    </Step>
                                </div>

                                {/* Beside the steps on a wide screen, after them otherwise */}
                                <aside className="space-y-5 border-t bg-muted/30 p-4 sm:p-6 lg:border-l lg:border-t-0">
                                    <div className="space-y-5 lg:sticky lg:top-0">
                                        <FormField control={form.control} name="enabled" render={({field}) => (
                                            <FormItem className={cn("rounded-2xl border p-4 transition-colors",
                                                field.value ? "border-main/50 bg-main/10" : "bg-card")}>
                                                <div className="flex items-center justify-between gap-3">
                                                    <div className="flex items-center gap-2">
                                                        {field.value
                                                            ? <Eye className="h-4 w-4 text-[#3b7037] dark:text-main" aria-hidden/>
                                                            : <EyeOff className="h-4 w-4 text-muted-foreground" aria-hidden/>}
                                                        <FormLabel className="text-sm font-semibold">
                                                            {field.value ? "Ouvert aux candidatures" : "Fermé"}
                                                        </FormLabel>
                                                    </div>
                                                    <FormControl>
                                                        <Switch checked={field.value} onCheckedChange={field.onChange}/>
                                                    </FormControl>
                                                </div>
                                                <FormDescription className="mt-2">
                                                    {field.value
                                                        ? "Visible sur la page Devenir bénévole, et ouvert aux candidatures."
                                                        : "Caché du site : personne ne peut candidater. Vous pouvez le rouvrir à tout moment."}
                                                </FormDescription>
                                                {recruitment && !recruitment.enabled && (
                                                    <p className="mt-2 text-sm">
                                                        {waitingLabel(recruitment.waitingCount)}
                                                        {recruitment.waitingCount > 0 && " : chacune recevra un e-mail de rappel à l'ouverture."}
                                                    </p>
                                                )}
                                            </FormItem>
                                        )}/>

                                        <div className="space-y-2">
                                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">Aperçu de l&apos;annonce</p>
                                            <div className="rounded-2xl border bg-card p-4">
                                                <div className="flex items-center gap-3">
                                                    <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-main/15 text-[#3b7037] dark:text-main">
                                                        <PreviewIcon className="h-5 w-5" aria-hidden/>
                                                    </span>
                                                    <p className="min-w-0 font-semibold leading-tight">{values.title || "Titre du recrutement"}</p>
                                                </div>
                                                <p className="mt-3 line-clamp-4 text-sm text-muted-foreground">
                                                    {values.shortDescription?.trim()
                                                        || values.description?.replace(/[#*_>`-]/g, "").trim()
                                                        || "La description apparaîtra ici."}
                                                </p>
                                            </div>
                                        </div>

                                        <div className="space-y-2">
                                            <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                                                Le formulaire · {fields.length} question{fields.length > 1 ? "s" : ""}
                                            </p>
                                            <ol className="divide-y rounded-2xl border bg-card text-sm">
                                                {fields.length === 0 && <li className="px-4 py-3 text-muted-foreground">Aucune question</li>}
                                                {fields.map((f, i) => (
                                                    <li key={i} className="flex items-baseline justify-between gap-3 px-4 py-2">
                                                        <span className="min-w-0 truncate">
                                                            {f.label || "Sans intitulé"}
                                                            {f.required && <span className="text-destructive" aria-label=" (obligatoire)"> *</span>}
                                                        </span>
                                                        <span className="shrink-0 text-xs text-muted-foreground">
                                                            {FIELD_TYPES.find(t => t.value === f.type)?.label ?? f.type}
                                                        </span>
                                                    </li>
                                                ))}
                                            </ol>
                                        </div>
                                    </div>
                                </aside>
                            </div>
                        </div>

                        <div className="flex flex-col-reverse gap-2 border-t bg-background px-5 py-3 sm:flex-row sm:items-center sm:justify-between sm:px-6">
                            <p className="text-sm text-destructive" role="status">
                                {errorCount > 0 ? "Vérifiez les champs signalés en rouge." : ""}
                            </p>
                            <div className="flex flex-col-reverse gap-2 sm:flex-row">
                                <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Annuler</Button>
                                <Button type="submit" disabled={isSubmitting}>
                                    {isSubmitting && <Loader2 className="animate-spin" aria-hidden/>}
                                    {isSubmitting ? "Enregistrement…" : recruitment ? "Enregistrer" : values.enabled ? "Publier" : "Enregistrer fermé"}
                                </Button>
                            </div>
                        </div>
                    </form>
                </Form>
            </DialogContent>
        </Dialog>
    );
}
