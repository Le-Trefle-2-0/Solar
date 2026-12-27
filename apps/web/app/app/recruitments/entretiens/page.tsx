import {notFound, redirect} from "next/navigation";
import {usesSolarApplications} from "@/lib/recruitmentWorkflow";
import {Page} from "@/components/ui";
import {constructMetadata} from "@/lib/metadata";
import {can, getAccess} from "@/lib/userPermissions";
import {getInterviewBoard} from "@/lib/recruitmentQueries";
import {RecruitmentTabs} from "@/components/recruitments/recruitment-tabs";
import {InterviewBoard} from "@/components/recruitments/interview-board";
import {InterviewVisioSetting} from "@/components/admin/settings/interview-visio-setting";
import {teamsConfigured, visioSettings} from "@/lib/teams";

export const metadata = constructMetadata({title: "Entretiens", noIndex: true});

/** This responsable's availability for interviews, and the interviews booked in the recruitments they handle. */
export default async function InterviewsPage() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    // Applications still go by e-mail (the switch in Recrutement): these pages wait for it
    if (!await usesSolarApplications()) redirect("/app/recruitments");
    const manages = can(access.permissions, "recruitments.manage");
    if (!manages && !can(access.permissions, "recruitments.review")) notFound();

    const board = await getInterviewBoard(access);
    // Where interviews take place: chosen by those who manage the recruitments
    const visio = manages ? await visioSettings() : null;
    return (
        <Page title="Entretiens"
              description="Donnez vos disponibilités : les personnes à l'étape « Entretien » y réservent le leur, de la durée choisie pour le recrutement.">
            <RecruitmentTabs active="interviews" manages={manages}/>
            <InterviewBoard me={access.userId} {...board}/>
            {visio && <div className="mt-8"><InterviewVisioSetting initial={visio.visio} organizer={visio.organizer} configured={teamsConfigured()}/></div>}
        </Page>
    );
}
