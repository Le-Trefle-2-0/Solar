import Image from "next/image";
import Link from "next/link";
import type {Metadata} from "next";
import logo from "@/public/logo.svg";
import {isValidApplicationLink} from "@/lib/security/applicationLink";
import {InterviewCall} from "@/components/recruitments/interview-call";
import prisma from "@/lib/prisma";

export const metadata: Metadata = {
    title: "Votre entretien | Le Trèfle 2.0",
    robots: {index: false, follow: false},
    referrer: "no-referrer",
};
export const dynamic = "force-dynamic";

/** The person's interview call, from their private link: audio, in the browser, through Solar's voice service. */
export default async function InterviewCallPage({params, searchParams}: {
    params: Promise<{id: string}>;
    searchParams: Promise<{s?: string}>;
}) {
    const {id} = await params;
    const {s} = await searchParams;
    const valid = isValidApplicationLink(id, s);
    // Held on Teams: its link, Solar's call is not used
    const teams = valid
        ? (await prisma.recruitmentInterview.findUnique({where: {applicationId: id}, select: {teamsJoinUrl: true}}))?.teamsJoinUrl ?? null
        : null;
    return (
        <main className="flex min-h-svh flex-col items-center bg-muted/30 px-4 py-10 sm:justify-center">
            <div className="w-full max-w-md">
                <div className="mb-8 flex items-center gap-3">
                    <Image src={logo} alt="" height={40} width={40}/>
                    <span className="font-semibold">Le Trèfle 2.0</span>
                </div>
                <h1 className="text-2xl font-semibold leading-snug">Votre entretien</h1>
                <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                    {teams
                        ? "Une réunion Microsoft Teams avec l'équipe de recrutement, depuis votre navigateur ou l'application Teams, sans compte Microsoft. Installez-vous au calme, avec des écouteurs si possible."
                        : "Un appel avec l'équipe de recrutement, depuis votre navigateur : le micro, et la caméra si vous le souhaitez. Installez-vous au calme, avec des écouteurs si possible."}
                </p>
                <div className="mt-8">
                    {teams ? (
                        <div className="rounded-2xl border bg-card p-5 text-sm">
                            <a href={teams} target="_blank" rel="noopener noreferrer"
                               className="inline-flex h-10 items-center rounded-md bg-primary px-4 font-medium text-primary-foreground hover:bg-primary/90">
                                Rejoindre la réunion Teams
                            </a>
                            <p className="mt-3 text-muted-foreground">Si vous patientez dans la salle d&apos;attente, l&apos;équipe vous fera entrer.</p>
                        </div>
                    ) : valid ? <InterviewCall application={id} signature={s!}/> : (
                        <p className="rounded-2xl border bg-card p-5 text-sm">Ce lien n&apos;est pas valable. Utilisez celui de votre dernier e-mail du Trèfle 2.0.</p>
                    )}
                </div>
                {valid && (
                    <Link href={`/candidature/${id}?s=${encodeURIComponent(s!)}`} className="mt-6 inline-block text-sm text-muted-foreground underline-offset-4 hover:underline">
                        Retour à ma candidature
                    </Link>
                )}
            </div>
        </main>
    );
}
