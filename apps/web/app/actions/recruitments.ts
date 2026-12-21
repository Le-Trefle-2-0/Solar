"use server";

import prisma from "@/lib/prisma";
import {can, getAccess} from "@/lib/userPermissions";
import {z} from "zod";
import {auth} from "@/lib/auth";
import {headers} from "next/headers";
import {revalidatePath} from "next/cache";

import {applicantName, applicantOf, recruitmentSchema, removedStagesInUse, stagesOf, templatesOf} from "@/lib/recruitments";
import {getReviewerCandidates} from "@/lib/recruitmentQueries";
import {renderEmailTemplate} from "@/lib/email-template";
import {applicationFileUrl, appUrl, mailApplicant, mailRecruitment} from "@/lib/recruitmentMail";
import {RECRUITMENT_WORKFLOW_KEY, usesSolarApplications} from "@/lib/recruitmentWorkflow";
import {mailApplicationAnswers, postApplicationAnswersToDiscord} from "@/lib/recruitmentLegacy";
import {allowPublicAction, TOO_MANY_REQUESTS} from "@/lib/security/actionRateLimit";
import {emailSubject, escapeDiscord, escapeHtml} from "@/lib/security/escape";
import {GROQ_CHAT_URL, groqModel} from "@/lib/groq";

async function summarizeDescription(title: string, description: string) {
    if (!process.env.GROQ_API_KEY) {
        console.warn("GROQ_API_KEY is not set. Skipping AI summarization.");
        return null;
    }

    try {
        const SYSTEM_PROMPT = `Tu es un assistant chargé de résumer des offres de recrutement pour des bénévoles. 
Ta tâche est de fournir un résumé court (maximum 2 phrases, environ 30-40 mots) qui donne envie de postuler et explique l'essentiel de la mission.
Réponds UNIQUEMENT avec un objet JSON au format: {"summary": "ton résumé ici"}.`;

        const model = await groqModel();

        const response = await fetch(GROQ_CHAT_URL, {
            method: 'POST',
            headers: {
                'Authorization': `Bearer ${process.env.GROQ_API_KEY}`,
                'Content-Type': 'application/json'
            },
            body: JSON.stringify({
                model: model,
                messages: [
                    {role: 'system', content: SYSTEM_PROMPT},
                    {
                        role: 'user',
                        content: `Titre du poste: ${title}\nDescription:\n${description}`
                    }
                ],
                temperature: 0.7,
                max_tokens: 300,
                response_format: {type: "json_object"}
            })
        });

        if (!response.ok) {
            const error = await response.text();
            console.error(`Groq API error (${response.status}, ${model}):`, error);
            return null;
        }

        const data = await response.json();
        let content = data.choices?.[0]?.message?.content;
        if (!content) return null;

        // Remove thinking process if present
        content = content.replace(/<think>[\s\S]*?(?:<\/think>|$)/gi, '').trim();

        const jsonMatch = content.match(/\{[\s\S]*\}/);
        if (jsonMatch) {
            content = jsonMatch[0];
        }

        const parsed = JSON.parse(content);
        return parsed.summary || null;
    } catch (error) {
        console.error("AI Summarization failed:", error);
        return null;
    }
}

/** At most this many characters per answer. */
const MAX_ANSWER_LENGTH = 10_000;


/**
 * Tells the recruitment's Discord channel that an application arrived: the recruitment and a link
 * to it in Solar, never the person's name or answers (they stay in Solar).
 */
async function announceApplicationOnDiscord(webhook: string, title: string, applicationId: string) {
    const response = await fetch(webhook, {
        method: "POST",
        headers: {"Content-Type": "application/json"},
        body: JSON.stringify({
            username: "Recrutement - Le Trèfle",
            avatar_url: `${appUrl()}/Logomark1024_marges.png`,
            // Never ping anyone, whatever the title says
            allowed_mentions: {parse: []},
            embeds: [{
                title: `Nouvelle candidature : ${escapeDiscord(title).slice(0, 200)}`,
                description: `[Ouvrir la candidature dans Solar](${applicationFileUrl(applicationId)})`,
                color: 0x5865F2,
                timestamp: new Date().toISOString(),
            }],
        }),
    });
    if (!response.ok) console.error(`Discord webhook error (${response.status}):`, await response.text());
}

export async function applyToRecruitment(recruitmentId: string, data: Record<string, any>) {
    if (!await allowPublicAction("application")) return {error: TOO_MANY_REQUESTS};
    const recruitment = await prisma.recruitment.findUnique({
        where: {id: recruitmentId},
    });

    if (!recruitment || !recruitment.enabled) {
        return {error: "Ce recrutement n'est plus disponible."};
    }


    // Only the fields of this recruitment, each bounded: never keys chosen by the sender (#265)
    const recruitmentFields = (recruitment.fields as any[]).filter(f => f && typeof f.name === "string");
    const answers: { label: string; value: string }[] = [];
    for (const field of recruitmentFields) {
        const raw = data?.[field.name];
        const value = (typeof raw === "string" || typeof raw === "number" || typeof raw === "boolean" ? String(raw) : "").trim();

        if (field.required && !value) {
            return {error: `Le champ "${field.label}" est obligatoire.`};
        }

        if (value) {
            if (field.min) {
                if (field.minUnit === "words") {
                    const wordCount = value.split(/\s+/).filter(Boolean).length;
                    if (wordCount < field.min) {
                        return {error: `Le champ "${field.label}" doit contenir au moins ${field.min} mots.`};
                    }
                } else {
                    if (value.length < field.min) {
                        return {error: `Le champ "${field.label}" doit contenir au moins ${field.min} caractères.`};
                    }
                }
            }

            if (value.length > MAX_ANSWER_LENGTH) {
                return {error: `Le champ "${field.label}" ne doit pas dépasser 10 000 caractères.`};
            }
        }
        answers.push({label: String(field.label ?? field.name).slice(0, 200), value});
    }

    const applicant = applicantOf(data);

    // As before Solar kept applications (until the switch in Recrutement): every answer by e-mail and on Discord
    if (!await usesSolarApplications()) {
        if (!await mailApplicationAnswers(recruitment, answers, {name: applicantName(applicant) || "Candidat", email: applicant.email})) {
            // Technical details stay in the server logs (#275)
            return {error: "Votre candidature n'a pas pu être envoyée. Réessayez plus tard."};
        }
        if (recruitment.discordWebhook) {
            try {
                await postApplicationAnswersToDiscord(recruitment.discordWebhook, recruitment.title, answers);
            } catch (discordErr) {
                console.error("Failed to send to Discord webhook:", discordErr);
            }
        }
        return {success: true};
    }

    // Kept in Solar first: the e-mails and Discord only say it arrived
    const stages = stagesOf(recruitment.stages);
    let applicationId: string;
    try {
        const application = await prisma.recruitmentApplication.create({
            data: {
                recruitmentId,
                firstName: applicant.firstName,
                lastName: applicant.lastName,
                email: applicant.email ?? "",
                answers,
                stage: stages[0].id,
                events: {create: {kind: "received"}},
            },
            select: {id: true},
        });
        applicationId = application.id;
    } catch (err) {
        console.error("[recruitments] application not saved:", err);
        return {error: "Une erreur est survenue lors de l'envoi de votre candidature. Réessayez plus tard."};
    }

    const name = applicantName(applicant);
    const safeTitle = escapeHtml(recruitment.title);

    // The recruitment's inbox: who applied, and where to read it
    await mailRecruitment(recruitment.contactEmail, applicationId, `[Recrutement] ${recruitment.title} - ${name}`,
        `<strong>${escapeHtml(name)}</strong> a candidaté au recrutement « ${safeTitle} ».`, applicant.email);

    // The person: their application arrived, and their private link
    if (applicant.email) {
        await mailApplicant(applicant.email, applicationId, `Votre candidature : ${recruitment.title}`, "Votre candidature est bien arrivée", `
            <p>Bonjour ${escapeHtml(applicant.firstName)},</p>
            <p>Merci pour votre candidature au poste « ${safeTitle} » au Trèfle 2.0. Elle est bien arrivée, et l'équipe de recrutement va la lire.</p>
            <p>Vous pouvez suivre où elle en est, et nous écrire, avec le lien ci-dessous.</p>`, {replyTo: recruitment.contactEmail});
    }

    if (recruitment.discordWebhook) {
        try {
            await announceApplicationOnDiscord(recruitment.discordWebhook, recruitment.title, applicationId);
        } catch (discordErr) {
            console.error("Failed to send to Discord webhook:", discordErr);
        }
    }

    return {success: true};
}

/**
 * Opening a recruitment e-mails everyone waiting for it, once: those it reached leave the
 * waitlist (#327 shows how many are waiting before opening).
 */
async function notifyWaitlist(id: string, title: string) {
    const waitlist = await prisma.recruitmentWaitlist.findMany({where: {recruitmentId: id}});
    if (waitlist.length === 0) return;

    const {getResendClient} = await import("@/lib/resend");
    const resend = getResendClient();

    const baseUrl = process.env.NEXT_PUBLIC_APP_URL || "https://letrefle.org";
    const recruitmentUrl = `${baseUrl}/benevoles/${id}`;
    const safeTitle = escapeHtml(title);

    const {html} = renderEmailTemplate({
        title: `Recrutement réouvert : ${safeTitle}`,
        content: `
            <div style="margin-bottom: 20px;">
                <p>Bonjour,</p>
                <p>Le recrutement pour le poste "<strong>${safeTitle}</strong>" vient d'être réouvert !</p>
                <p>Vous aviez demandé à être prévenu de cette réouverture. Vous pouvez maintenant postuler en cliquant sur le bouton ci-dessous :</p>
                <div style="text-align: center; margin: 30px 0;">
                    <a href="${recruitmentUrl}" style="background-color: #0070f3; color: white; padding: 12px 24px; text-decoration: none; border-radius: 5px; font-weight: bold;">Postuler maintenant</a>
                </div>
            </div>
        `,
        footer: `Vous recevez cet email car vous vous êtes inscrit sur la liste d'attente pour ce recrutement.`
    });

    const notifiedEmails: string[] = [];
    for (const entry of waitlist) {
        try {
            await resend.emails.send({
                from: "Le Trèfle 2.0 <noreply@solar.letrefle.org>",
                to: entry.email,
                subject: emailSubject(`[Réouverture] ${title} - Solar`),
                html,
            });
            notifiedEmails.push(entry.email);
        } catch (err) {
            console.error("Failed to send a waitlist notification:", err);
        }
    }

    if (notifiedEmails.length > 0) {
        await prisma.recruitmentWaitlist.deleteMany({
            where: {recruitmentId: id, email: {in: notifiedEmails}},
        });
    }
}

/** The responsables kept from a form: only members who may handle applications. Not exported (it would be an action). */
async function allowedResponsables(ids: string[]): Promise<string[]> {
    const allowed = new Set((await getReviewerCandidates()).map(c => c.id));
    return [...new Set(ids)].filter(id => allowed.has(id));
}

/** The interviewers kept from a form: members who may handle applications, each once. */
async function allowedInterviewers(list: {userId: string; required: boolean}[]) {
    const allowed = new Set(await allowedResponsables(list.map(i => i.userId)));
    const seen = new Set<string>();
    return list.filter(i => allowed.has(i.userId) && !seen.has(i.userId) && seen.add(i.userId));
}

/** A pôle that exists, or none. */
async function existingCategory(id: string | null): Promise<string | null> {
    if (!id) return null;
    return (await prisma.recruitmentCategory.findUnique({where: {id}, select: {id: true}}))?.id ?? null;
}

/** What the admin list shows of a recruitment after it is saved. */
async function recruitmentRow(id: string) {
    const r = await prisma.recruitment.findUniqueOrThrow({
        where: {id},
        include: {
            _count: {select: {waitlist: true, applications: true}},
            interviewers: {select: {userId: true, required: true}, orderBy: {createdAt: "asc"}},
        },
    });
    const {_count, ...recruitment} = r;
    return {
        ...recruitment,
        stages: stagesOf(recruitment.stages),
        messageTemplates: templatesOf(recruitment.messageTemplates),
        waitingCount: _count.waitlist,
        applicationCount: _count.applications,
    };
}

export async function createRecruitment(data: z.infer<typeof recruitmentSchema>) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "recruitments.manage");

    if (!session || !isAuthorized) {
        throw new Error("Non autorisé");
    }

    const validated = recruitmentSchema.parse(data);

    let shortDescription = validated.shortDescription;
    if (!shortDescription) {
        shortDescription = await summarizeDescription(validated.title, validated.description);
    }

    // A new recruitment goes first; the admin list reorders them
    const first = await prisma.recruitment.aggregate({_min: {order: true}});
    const recruitment = await prisma.recruitment.create({
        data: {
            order: (first._min.order ?? 1) - 1,
            title: validated.title,
            description: validated.description,
            shortDescription: shortDescription,
            icon: validated.icon,
            contactEmail: validated.contactEmail,
            discordWebhook: validated.discordWebhook,
            fields: validated.fields as any,
            enabled: validated.enabled,
            stages: validated.stages,
            messageTemplates: validated.messageTemplates,
            memberRole: validated.memberRole || null,
            categoryId: await existingCategory(validated.categoryId),
            interviewDurationMin: validated.interviewDurationMin,
            interviewMinPeople: validated.interviewMinPeople,
            interviewers: {create: await allowedInterviewers(validated.interviewers)},
        },
    });

    revalidatePath("/app/recruitments");
    return recruitmentRow(recruitment.id);
}

export async function updateRecruitment(id: string, data: z.infer<typeof recruitmentSchema>) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "recruitments.manage");

    if (!session || !isAuthorized) {
        throw new Error("Non autorisé");
    }

    const validated = recruitmentSchema.parse(data);

    const oldRecruitment = await prisma.recruitment.findUnique({
        where: {id},
        select: {enabled: true, title: true, description: true, shortDescription: true, stages: true},
    });

    if (!oldRecruitment) {
        throw new Error("Recrutement introuvable");
    }

    // A step still holding applications stays: they would no longer be anywhere
    const counts = Object.fromEntries((await prisma.recruitmentApplication.groupBy({
        by: ["stage"], where: {recruitmentId: id}, _count: {_all: true},
    })).map(g => [g.stage, g._count._all]));
    const inUse = removedStagesInUse(stagesOf(oldRecruitment.stages), validated.stages, counts);
    if (inUse.length) {
        // Returned, not thrown: a thrown message never reaches the page in production
        return {error: `Des candidatures sont encore à l'étape « ${inUse[0].label} » : déplacez-les avant de la retirer.`};
    }

    let shortDescription = validated.shortDescription;
    // Automatically generate shortDescription if:
    // 1. It is explicitly cleared (empty string)
    // 2. It is not provided AND the description has changed
    const descriptionChanged = validated.description !== oldRecruitment.description;
    const shouldSummarize =
        shortDescription === "" ||
        (!shortDescription && descriptionChanged);

    if (shouldSummarize) {
        shortDescription = await summarizeDescription(validated.title, validated.description);
    }

    const recruitment = await prisma.recruitment.update({
        where: {id},
        data: {
            title: validated.title,
            description: validated.description,
            shortDescription: shortDescription,
            icon: validated.icon,
            contactEmail: validated.contactEmail,
            discordWebhook: validated.discordWebhook,
            fields: validated.fields as any,
            enabled: validated.enabled,
            stages: validated.stages,
            messageTemplates: validated.messageTemplates,
            memberRole: validated.memberRole || null,
            categoryId: await existingCategory(validated.categoryId),
            interviewDurationMin: validated.interviewDurationMin,
            interviewMinPeople: validated.interviewMinPeople,
            interviewers: {deleteMany: {}, create: await allowedInterviewers(validated.interviewers)},
        },
    });

    // If reopening, notify the waitlist
    if (!oldRecruitment.enabled && validated.enabled) await notifyWaitlist(id, recruitment.title);

    revalidatePath("/app/recruitments");
    revalidatePath(`/benevoles/${id}`);
    return recruitmentRow(id);
}

export async function deleteRecruitment(id: string) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "recruitments.manage");

    if (!session || !isAuthorized) {
        throw new Error("Non autorisé");
    }

    await prisma.recruitment.delete({
        where: {id},
    });

    revalidatePath("/app/recruitments");
    return {success: true};
}

export async function toggleRecruitment(id: string, enabled: boolean) {
    const session = await auth.api.getSession({
        headers: await headers(),
    });

    const access = await getAccess();
    const isAuthorized = !!access && can(access.permissions, "recruitments.manage");

    if (!session || !isAuthorized) {
        throw new Error("Non autorisé");
    }

    const oldRecruitment = await prisma.recruitment.findUnique({
        where: {id},
        select: {enabled: true, title: true},
    });

    if (!oldRecruitment) {
        throw new Error("Recrutement introuvable");
    }

    const recruitment = await prisma.recruitment.update({
        where: {id},
        data: {enabled},
    });

    // If reopening, notify the waitlist
    if (!oldRecruitment.enabled && enabled) await notifyWaitlist(id, recruitment.title);

    revalidatePath("/app/recruitments");
    revalidatePath(`/benevoles/${id}`);
    return recruitmentRow(id);
}

/** Puts the recruitments in this order, in the admin as on the public page (closed ones still after open ones). */
export async function reorderRecruitments(recruitmentIds: string[]) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "recruitments.manage")) throw new Error("Non autorisé");
    const ids = z.array(z.string().min(1).max(40)).max(500).parse(recruitmentIds);
    await prisma.$transaction(ids.map((id, order) => prisma.recruitment.updateMany({where: {id}, data: {order}})));
    revalidatePath("/app/recruitments");
    revalidatePath("/benevoles");
    return {success: true};
}

/** How many people wait for this recruitment to open, read just before confirming it (#327). */
export async function getWaitingCount(id: string): Promise<number> {
    const access = await getAccess();
    if (!access || !can(access.permissions, "recruitments.manage")) throw new Error("Non autorisé");
    return prisma.recruitmentWaitlist.count({where: {recruitmentId: id}});
}

export async function joinWaitlist(recruitmentId: string, email: string) {
    if (!await allowPublicAction("waitlist")) return {error: TOO_MANY_REQUESTS};
    const recruitment = await prisma.recruitment.findUnique({
        where: {id: recruitmentId},
    });

    if (!recruitment) {
        return {error: "Recrutement introuvable."};
    }

    if (recruitment.enabled) {
        return {error: "Ce recrutement est ouvert, vous pouvez postuler directement."};
    }

    const emailSchema = z.string().email("Email invalide");
    const validatedEmail = emailSchema.safeParse(email);

    if (!validatedEmail.success) {
        return {error: validatedEmail.error.issues[0].message};
    }

    try {
        await prisma.recruitmentWaitlist.upsert({
            where: {
                email_recruitmentId: {
                    email: validatedEmail.data,
                    recruitmentId,
                },
            },
            create: {
                email: validatedEmail.data,
                recruitmentId,
            },
            update: {},
        });

        return {success: true};
    } catch (err) {
        console.error("Failed to join waitlist:", err);
        return {error: "Une erreur est survenue lors de l'inscription à la liste d'attente."};
    }
}

/**
 * The switch between the two ways applications go (lib/recruitmentWorkflow.ts), for every
 * recruitment at once: by e-mail as before, or kept and handled in Solar.
 */
export async function setRecruitmentWorkflow(solar: boolean): Promise<{success: true} | {error: string}> {
    const access = await getAccess();
    if (!access || !can(access.permissions, "recruitments.manage")) return {error: "Non autorisé"};
    const value = solar ? "solar" : "email";
    await prisma.settings.upsert({where: {key: RECRUITMENT_WORKFLOW_KEY}, create: {key: RECRUITMENT_WORKFLOW_KEY, value}, update: {value}});
    revalidatePath("/app/recruitments", "layout");
    return {success: true};
}

// ---- Pôles: who handles the applications of their recruitments ----

const categorySchema = z.object({
    name: z.string().trim().min(1, "Le nom est obligatoire").max(100),
    memberIds: z.array(z.string().min(1).max(64)).max(20),
});

async function managesRecruitments() {
    const access = await getAccess();
    return !!access && can(access.permissions, "recruitments.manage");
}

/** Creates a pôle, or renames one and sets its responsables. */
export async function saveCategory(id: string | null, input: z.input<typeof categorySchema>): Promise<{success: true} | {error: string}> {
    if (!await managesRecruitments()) return {error: "Non autorisé"};
    const parsed = categorySchema.safeParse(input);
    if (!parsed.success) return {error: parsed.error.issues[0]?.message ?? "Pôle invalide"};
    const memberIds = await allowedResponsables(parsed.data.memberIds);
    if (id) {
        const found = await prisma.recruitmentCategory.findUnique({where: {id}, select: {id: true}});
        if (!found) return {error: "Ce pôle n'existe plus."};
        await prisma.recruitmentCategory.update({
            where: {id},
            data: {name: parsed.data.name, members: {deleteMany: {}, create: memberIds.map(userId => ({userId}))}},
        });
    } else {
        const last = await prisma.recruitmentCategory.aggregate({_max: {order: true}});
        await prisma.recruitmentCategory.create({
            data: {name: parsed.data.name, order: (last._max.order ?? 0) + 1, members: {create: memberIds.map(userId => ({userId}))}},
        });
    }
    revalidatePath("/app/recruitments", "layout");
    return {success: true};
}

/** Deletes a pôle: its recruitments keep going, without responsables until given another. */
export async function deleteCategory(id: string): Promise<{success: true} | {error: string}> {
    if (!await managesRecruitments()) return {error: "Non autorisé"};
    await prisma.recruitmentCategory.deleteMany({where: {id: String(id)}});
    revalidatePath("/app/recruitments", "layout");
    return {success: true};
}
