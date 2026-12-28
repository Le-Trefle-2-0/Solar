import {notFound, redirect} from "next/navigation";
import {usesSolarApplications} from "@/lib/recruitmentWorkflow";
import {Page} from "@/components/ui";
import {constructMetadata} from "@/lib/metadata";
import {can, getAccess} from "@/lib/userPermissions";
import {getApplications} from "@/lib/recruitmentQueries";
import {RecruitmentTabs} from "@/components/recruitments/recruitment-tabs";
import {ApplicationsClient} from "@/components/recruitments/applications-client";

export const metadata = constructMetadata({title: "Candidatures", noIndex: true});

/** The applications this member handles: every one for the recruitments' managers, their recruitments' for recruiters. */
export default async function ApplicationsPage({searchParams}: {searchParams: Promise<{recrutement?: string}>}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    // Applications still go by e-mail (the switch in Recrutement): these pages wait for it
    if (!await usesSolarApplications()) redirect("/app/recruitments");
    const manages = can(access.permissions, "recruitments.manage");
    if (!manages && !can(access.permissions, "recruitments.review")) notFound();

    const {recruitments, applications} = await getApplications(access);
    const {recrutement} = await searchParams;

    return (
        <Page title="Candidatures"
              description={manages
                  ? "Les candidatures reçues par tous les recrutements."
                  : "Les candidatures des recrutements dont vous êtes recruteur·rice."}>
            <RecruitmentTabs active="applications" manages={manages}/>
            <ApplicationsClient recruitments={recruitments} applications={applications}
                                initialRecruitment={recruitments.some(r => r.id === recrutement) ? recrutement! : null}/>
        </Page>
    );
}
