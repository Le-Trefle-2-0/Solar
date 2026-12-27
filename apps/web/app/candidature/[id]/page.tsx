import Image from "next/image";
import type {Metadata} from "next";
import {constructMetadata} from "@/lib/metadata";
import prisma from "@/lib/prisma";
import logo from "@/public/logo.svg";
import {isValidApplicationLink} from "@/lib/security/applicationLink";
import {publicStatus, stageOf, stagesOf} from "@/lib/recruitments";
import {freeInterviewTimes} from "@/lib/interviewBooking";
import {usesTeams} from "@/lib/teams";
import {CandidaturePortal} from "@/components/recruitments/candidature-portal";
import {InterviewBooking} from "@/components/recruitments/interview-booking";

export const metadata: Metadata = {
    ...constructMetadata({title: "Votre candidature", noIndex: true, share: "candidature"}),
    // The link carries its signature: never sent on to another site
    referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

/**
 * The person's private link to their application, from their e-mails: where it stands, the
 * messages of the recruiters and their own, and (step « Entretien ») their interview. Without
 * an account; the signature in the link is the key.
 */
export default async function CandidaturePage({params, searchParams}: {
    params: Promise<{id: string}>;
    searchParams: Promise<{s?: string}>;
}) {
    const {id} = await params;
    const {s} = await searchParams;
    const application = isValidApplicationLink(id, s) ? await prisma.recruitmentApplication.findUnique({
        where: {id},
        select: {
            id: true, firstName: true, email: true, stage: true, createdAt: true, withdrawnAt: true, recruitmentId: true,
            recruitment: {select: {title: true, stages: true, interviewDurationMin: true}},
            interview: {select: {id: true, startsAt: true, durationMin: true, teamsJoinUrl: true}},
            events: {
                where: {kind: {in: ["message_in", "message_out", "stage"]}},
                orderBy: {createdAt: "asc"},
                select: {id: true, kind: true, content: true, toStage: true, createdAt: true},
            },
        },
    }) : null;

    // At an interview step: their interview, or the times they can choose from
    const atInterview = !!application && !application.withdrawnAt
        && stageOf(stagesOf(application.recruitment.stages), application.stage).kind === "interview";
    // The times free in the responsables' availability (their own interview frees its time when moving)
    const free = atInterview ? (await freeInterviewTimes(application!.recruitmentId, application!.interview?.id)).starts : [];
    // Where it takes place: the booked interview's own, or where the next bookings go
    const onTeams = atInterview && (application!.interview ? !!application!.interview.teamsJoinUrl : !!await usesTeams());

    return (
        <main className="flex min-h-svh flex-col items-center bg-muted/30 px-4 py-10">
            <div className="w-full max-w-2xl">
                <div className="mb-8 flex items-center gap-3">
                    <Image src={logo} alt="" height={40} width={40}/>
                    <span className="font-semibold">Le Trèfle 2.0</span>
                </div>
                {application ? (
                    <CandidaturePortal
                        id={application.id}
                        signature={s!}
                        firstName={application.firstName}
                        recruitment={application.recruitment.title}
                        receivedAt={application.createdAt}
                        status={publicStatus(stagesOf(application.recruitment.stages), application.stage, application.events, !!application.withdrawnAt)}
                        messages={application.events.filter(e => e.kind !== "stage").map(e => ({
                            id: e.id, mine: e.kind === "message_in", content: e.content ?? "", at: e.createdAt,
                        }))}
                    >
                        {atInterview && (
                            <InterviewBooking id={application.id} signature={s!} booked={application.interview} mailed={!!application.email} teams={onTeams}
                                              durationMin={application.recruitment.interviewDurationMin}
                                              starts={free.map(f => f.startsAt.toISOString())}/>
                        )}
                    </CandidaturePortal>
                ) : (
                    <div className="rounded-2xl border bg-card p-6">
                        <h1 className="text-xl font-semibold">Lien non valable</h1>
                        <p className="mt-2 text-sm text-muted-foreground">
                            Ce lien est incomplet, ou la candidature a été effacée. Utilisez le lien de votre dernier e-mail du Trèfle 2.0,
                            ou écrivez-nous à contact@letrefle.org.
                        </p>
                    </div>
                )}
            </div>
        </main>
    );
}
