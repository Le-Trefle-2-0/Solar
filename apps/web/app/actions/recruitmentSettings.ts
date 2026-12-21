"use server";

import {z} from "zod";
import {revalidatePath} from "next/cache";
import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {GROQ_MODEL_KEY, groqModel, groqModels, type GroqModel} from "@/lib/groq";
import {TEAMS_ORGANIZER_KEY, teamsConfigured, testTeams, VISIO_KEY} from "@/lib/teams";

/*
 * The summary's Groq model (Configuration › Site public, settings.manage) and where interviews
 * take place (Recrutement › Entretiens, recruitments.manage).
 */

const SITE_PATH = "/app/admin/settings/site";
const INTERVIEWS_PATH = "/app/recruitments/entretiens";

async function allowed(permission: string) {
    const access = await getAccess();
    return !!access && can(access.permissions, permission);
}
const settingsManager = () => allowed("settings.manage");
const manager = () => allowed("recruitments.manage");

const store = (key: string, value: string) =>
    prisma.settings.upsert({where: {key}, create: {key, value}, update: {value}});

/** The models Groq offers now, and the one in use. `fresh`: asks Groq again. */
export async function loadGroqModels(fresh = false): Promise<{models: GroqModel[]; current: string} | {error: string}> {
    if (!await settingsManager()) return {error: "Non autorisé"};
    if (!process.env.GROQ_API_KEY) return {error: "GROQ_API_KEY n'est pas défini sur le serveur."};
    const models = await groqModels(fresh === true);
    if (!models) return {error: "Groq ne répond pas. Réessayez dans un instant."};
    return {models, current: await groqModel()};
}

/** Chooses the model; only one Groq offers now. */
export async function setGroqModel(model: string): Promise<{success: true} | {error: string}> {
    if (!await settingsManager()) return {error: "Non autorisé"};
    const models = await groqModels(true);
    if (!models) return {error: "Groq ne répond pas : le modèle n'a pas pu être vérifié."};
    if (typeof model !== "string" || !models.some(m => m.id === model)) return {error: "Ce modèle n'est pas proposé par Groq."};
    await store(GROQ_MODEL_KEY, model);
    revalidatePath(SITE_PATH);
    return {success: true};
}

const visioSchema = z.discriminatedUnion("visio", [
    z.object({visio: z.literal("solar")}),
    z.object({visio: z.literal("teams"), organizer: z.string().trim().toLowerCase().email("Une adresse e-mail Microsoft 365").max(320)}),
]);

/**
 * Where the next interviews take place. Teams only once its organizer's calendar answers: an
 * interview never waits on a setting that cannot work. Interviews already booked keep theirs.
 */
export async function setVisio(input: z.input<typeof visioSchema>): Promise<{success: true} | {error: string}> {
    if (!await manager()) return {error: "Non autorisé"};
    const parsed = visioSchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message ?? "Réglage invalide"};
    if (parsed.data.visio === "teams") {
        const test = await testTeams(parsed.data.organizer);
        if (!test.ok) return {error: test.error};
        await store(TEAMS_ORGANIZER_KEY, parsed.data.organizer);
    }
    await store(VISIO_KEY, parsed.data.visio);
    revalidatePath(INTERVIEWS_PATH);
    return {success: true};
}

/** « Tester » : the app's token, and the organizer's calendar. */
export async function checkTeams(organizer: string): Promise<{success: true} | {error: string}> {
    if (!await manager()) return {error: "Non autorisé"};
    const email = z.string().trim().toLowerCase().email().max(320).safeParse(organizer);
    if (!email.success) return {error: "Une adresse e-mail Microsoft 365"};
    if (!teamsConfigured()) return {error: "MS_TENANT_ID, MS_CLIENT_ID et MS_CLIENT_SECRET ne sont pas définis sur le serveur."};
    const test = await testTeams(email.data);
    return test.ok ? {success: true} : {error: test.error};
}
