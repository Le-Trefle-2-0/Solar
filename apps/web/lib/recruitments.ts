import {z} from "zod";

export const fieldSchema = z.object({
    name: z.string().min(1),
    label: z.string().min(1),
    type: z.string(), // "text" | "email" | "textarea" | "number"
    required: z.boolean(),
    min: z.number().optional().nullable(),
    minUnit: z.enum(["chars", "words"]),
});

export const recruitmentSchema = z.object({
    title: z.string().min(1, "Le titre est obligatoire"),
    description: z.string().min(1, "La description est obligatoire"),
    shortDescription: z.string().optional().nullable(),
    icon: z.string().optional().nullable(),
    contactEmail: z.string().email("Email de contact invalide").optional().nullable().or(z.literal("")),
    discordWebhook: z.string().url("URL de webhook invalide").optional().nullable().or(z.literal("")),
    fields: z.array(fieldSchema),
    enabled: z.boolean(),
});

export type RecruitmentField = z.infer<typeof fieldSchema>;
export type RecruitmentValues = z.infer<typeof recruitmentSchema>;

/** How many people wait for a closed recruitment to open: each gets one e-mail when it does (#327). */
export function waitingLabel(count: number): string {
    if (count <= 0) return "Personne n'attend l'ouverture";
    return count === 1 ? "1 personne attend l'ouverture" : `${count} personnes attendent l'ouverture`;
}

/** The confirmation before opening a recruitment: who will be e-mailed, and that it is at once. */
export function openingWarning(count: number): string {
    if (count <= 0) return "Personne n'est inscrit pour être prévenu : aucun e-mail ne partira.";
    return count === 1
        ? "1 personne inscrite pour être prévenue recevra aussitôt un e-mail de rappel."
        : `${count} personnes inscrites pour être prévenues recevront aussitôt un e-mail de rappel.`;
}

/** The place of recruitments in every list: open ones first, then closed ones, each in the chosen order. */
export function compareRecruitments(a: { enabled: boolean; order: number }, b: { enabled: boolean; order: number }): number {
    return Number(b.enabled) - Number(a.enabled) || a.order - b.order;
}
