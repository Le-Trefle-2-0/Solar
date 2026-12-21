import {z} from "zod";

export const fieldSchema = z.object({
    name: z.string().min(1),
    label: z.string().min(1),
    type: z.string(), // "text" | "email" | "textarea" | "number"
    required: z.boolean(),
    min: z.number().optional().nullable(),
    minUnit: z.enum(["chars", "words"]),
});

/**
 * The steps an application goes through. Their kind says what they mean, whatever their name:
 * - new: just received (the first step, and only it);
 * - review, interview: in progress (step 3 of the recruitment work books the interviews);
 * - accepted, rejected: decided (the application is then closed).
 */
export const STAGE_KINDS = ["new", "review", "interview", "accepted", "rejected"] as const;
export type StageKind = typeof STAGE_KINDS[number];

export const STAGE_KIND_LABELS: Record<StageKind, string> = {
    new: "Reçue",
    review: "En cours",
    interview: "Entretien",
    accepted: "Retenue",
    rejected: "Non retenue",
};

export const stageSchema = z.object({
    id: z.string().regex(/^[a-z0-9-]{1,64}$/),
    label: z.string().trim().min(1, "Chaque étape a un nom").max(40, "40 caractères au plus"),
    kind: z.enum(STAGE_KINDS),
});
export type RecruitmentStage = z.infer<typeof stageSchema>;

export const DEFAULT_STAGES: RecruitmentStage[] = [
    {id: "new", label: "Reçue", kind: "new"},
    {id: "review", label: "En étude", kind: "review"},
    {id: "interview", label: "Entretien", kind: "interview"},
    {id: "accepted", label: "Retenue", kind: "accepted"},
    {id: "rejected", label: "Non retenue", kind: "rejected"},
];

/** A recruitment's steps: received first (only it), then at least one way to retain and one to decline. */
export const stagesSchema = z.array(stageSchema).min(3).max(12).superRefine((stages, ctx) => {
    if (stages[0]?.kind !== "new" || stages.filter(s => s.kind === "new").length !== 1) {
        ctx.addIssue({code: "custom", message: "La première étape, et elle seule, est celle de la candidature reçue."});
    }
    if (!stages.some(s => s.kind === "accepted")) ctx.addIssue({code: "custom", message: "Il faut une étape « retenue »."});
    if (!stages.some(s => s.kind === "rejected")) ctx.addIssue({code: "custom", message: "Il faut une étape « non retenue »."});
    if (new Set(stages.map(s => s.id)).size !== stages.length) ctx.addIssue({code: "custom", message: "Deux étapes ont le même identifiant."});
});

/** The steps stored with a recruitment, or the default ones (none stored, or unreadable). */
export function stagesOf(stored: unknown): RecruitmentStage[] {
    const parsed = stagesSchema.safeParse(stored);
    return parsed.success ? parsed.data : DEFAULT_STAGES;
}

/** A new step's id, from its name, distinct from the others. */
export function newStageId(label: string, taken: readonly string[]): string {
    const base = label.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase()
        .replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "etape";
    let id = base;
    for (let n = 2; taken.includes(id); n++) id = `${base}-${n}`;
    return id;
}

/** The step of an application, even one whose step no longer exists (shown as such, never lost). */
export function stageOf(stages: readonly RecruitmentStage[], id: string): RecruitmentStage {
    return stages.find(s => s.id === id) ?? {id, label: "Étape supprimée", kind: "review"};
}

export const isDecided = (kind: StageKind) => kind === "accepted" || kind === "rejected";

/** The steps removed by an edit that still hold applications: such an edit is refused. */
export function removedStagesInUse(before: readonly RecruitmentStage[], after: readonly RecruitmentStage[],
                                   counts: Readonly<Record<string, number>>): RecruitmentStage[] {
    const kept = new Set(after.map(s => s.id));
    return before.filter(s => !kept.has(s.id) && (counts[s.id] ?? 0) > 0);
}

/** Who the person is, from the form's usual fields: what lists and e-mails show. */
export function applicantOf(data: unknown): {firstName: string; lastName: string; email: string | null} {
    const answer = (name: string) => {
        const raw = (data as Record<string, unknown> | null)?.[name];
        return typeof raw === "string" ? raw.trim().slice(0, 200) : "";
    };
    const email = answer("email");
    return {
        firstName: answer("firstName"),
        lastName: answer("lastName"),
        email: z.string().email().safeParse(email).success ? email : null,
    };
}

export function applicantName(a: {firstName: string; lastName: string}): string {
    return `${a.firstName} ${a.lastName}`.trim() || "Candidat·e sans nom";
}

/**
 * Whether a member handles a recruitment's applications: recruitments.manage, every one; with
 * recruitments.review, those of the pôles they are a responsable of. Neither: none.
 */
export function handlesApplications(permissions: readonly string[], userId: string, responsableIds: readonly string[]): boolean {
    if (permissions.includes("admin.sudo") || permissions.includes("recruitments.manage")) return true;
    return permissions.includes("recruitments.review") && responsableIds.includes(userId);
}

/** What to read of a recruitment to know who handles it (see handlersOf, interviewRuleOf). */
export const HANDLERS = {
    interviewMinPeople: true,
    category: {select: {members: {select: {userId: true}}}},
    interviewers: {select: {userId: true, required: true}, orderBy: {createdAt: "asc"}},
} as const;

type Handled = {
    interviewMinPeople: number;
    category: {members: {userId: string}[]} | null;
    interviewers: {userId: string; required: boolean}[];
};

/** Who handles a recruitment's applications: its pôle's responsables, and its interviewers. */
export function handlersOf(r: Omit<Handled, "interviewMinPeople">): string[] {
    return [...new Set([...(r.category?.members.map(m => m.userId) ?? []), ...r.interviewers.map(i => i.userId)])];
}

/**
 * Who may hold its interviews, and how many together: the interviewers chosen for it, or by
 * default its pôle's responsables, any one of them.
 */
export function interviewRuleOf(r: Handled): {people: {userId: string; required: boolean}[]; min: number} {
    const people = r.interviewers.length
        ? r.interviewers.map(i => ({userId: i.userId, required: i.required}))
        : (r.category?.members ?? []).map(m => ({userId: m.userId, required: false}));
    return {people, min: Math.max(1, r.interviewMinPeople)};
}

export function applicationsLabel(count: number): string {
    if (count <= 0) return "Aucune candidature";
    return count === 1 ? "1 candidature" : `${count} candidatures`;
}

/** Message templates by step id: offered when writing to a person whose application is at that step. */
export const MAX_MESSAGE_LENGTH = 5000;
export const templatesSchema = z.record(z.string().max(64), z.string().max(MAX_MESSAGE_LENGTH));
export type MessageTemplates = z.infer<typeof templatesSchema>;

export function templatesOf(stored: unknown): MessageTemplates {
    const parsed = templatesSchema.safeParse(stored);
    return parsed.success ? Object.fromEntries(Object.entries(parsed.data).filter(([, t]) => t.trim())) : {};
}

/** What can be written in a template, replaced when it is used. */
export const TEMPLATE_FIELDS = [
    {key: "prenom", label: "le prénom"},
    {key: "nom", label: "le nom"},
    {key: "recrutement", label: "le recrutement"},
] as const;

export function fillTemplate(text: string, values: {firstName: string; lastName: string; recruitment: string}): string {
    const map: Record<string, string> = {prenom: values.firstName, nom: values.lastName, recrutement: values.recruitment};
    return text.replace(/\{(prenom|nom|recrutement)\}/g, (_, k: string) => map[k] ?? "");
}

type Event = {kind: string; toStage?: string | null; createdAt: Date | string};
const time = (d: Date | string) => new Date(d).getTime();

/**
 * Where the application stands, as the person sees it on their private link. A decision (retained,
 * declined) shows only once a recruiter has written to them since: the step can change before
 * anyone tells them, and they learn it from a person, not from a label.
 */
export function publicStatus(stages: readonly RecruitmentStage[], stageId: string, events: readonly Event[],
                             withdrawn: boolean): {label: string; kind: StageKind | "withdrawn"} {
    if (withdrawn) return {label: "Candidature retirée", kind: "withdrawn"};
    const stage = stageOf(stages, stageId);
    if (stage.kind === "new") return {label: "Reçue", kind: "new"};
    if (stage.kind === "interview") return {label: "Entretien", kind: "interview"};
    if (stage.kind === "review") return {label: "En cours d'étude", kind: "review"};
    const reached = Math.max(0, ...events.filter(e => e.kind === "stage" && e.toStage === stageId).map(e => time(e.createdAt)));
    const told = events.some(e => e.kind === "message_out" && time(e.createdAt) >= reached);
    if (!told) return {label: "En cours d'étude", kind: "review"};
    return stage.kind === "accepted" ? {label: "Retenue", kind: "accepted"} : {label: "Non retenue", kind: "rejected"};
}

/** The person wrote last: their message waits for an answer. */
export function awaitsAnswer(events: readonly Event[]): boolean {
    const messages = events.filter(e => e.kind === "message_in" || e.kind === "message_out");
    const last = messages.reduce<Event | null>((a, e) => (!a || time(e.createdAt) >= time(a.createdAt) ? e : a), null);
    return last?.kind === "message_in";
}

export const recruitmentSchema = z.object({
    title: z.string().min(1, "Le titre est obligatoire"),
    description: z.string().min(1, "La description est obligatoire"),
    shortDescription: z.string().optional().nullable(),
    icon: z.string().optional().nullable(),
    contactEmail: z.string().email("Email de contact invalide").optional().nullable().or(z.literal("")),
    discordWebhook: z.string().url("URL de webhook invalide").optional().nullable().or(z.literal("")),
    fields: z.array(fieldSchema),
    enabled: z.boolean(),
    stages: stagesSchema,
    /** The pôle whose responsables handle the applications and hold the interviews */
    categoryId: z.string().min(1).max(64).nullable(),
    /** How long an interview lasts, in minutes (lib/interviews.ts DURATIONS) */
    interviewDurationMin: z.number().int().refine(d => [20, 30, 45, 60, 90].includes(d), "Durée non proposée"),
    /** Empty: the pôle's responsables, any one of them */
    interviewers: z.array(z.object({userId: z.string().min(1).max(64), required: z.boolean()})).max(20),
    interviewMinPeople: z.number().int().min(1).max(10),
    messageTemplates: templatesSchema,
    /** The role a retained person is invited with; empty: chosen at invitation */
    memberRole: z.string().max(191).optional().nullable(),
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
