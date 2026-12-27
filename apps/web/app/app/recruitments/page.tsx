import {can, getAccess} from "@/lib/userPermissions";
import {notFound, redirect} from "next/navigation";
import {getCategories, getMemberRoles, getRecruitments, getReviewerCandidates} from "@/lib/recruitmentQueries";
import {CategoryManager} from "@/components/recruitments/category-manager";
import {RecruitmentClient} from "@/components/recruitments/recruitment-client";
import {RecruitmentTabs} from "@/components/recruitments/recruitment-tabs";
import {WorkflowSwitch} from "@/components/recruitments/workflow-switch";
import {usesSolarApplications} from "@/lib/recruitmentWorkflow";

import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";

export const metadata = constructMetadata({
    title: "Gestion des Recrutements",
    noIndex: true,
});

export default async function RecruitmentsPage() {
    // Permission-based: role names grant nothing by themselves
    const access = await getAccess();
    if (!access) notFound();
    const solar = await usesSolarApplications();
    if (!can(access.permissions, 'recruitments.manage')) {
        // Recruiters handle applications, without configuring the recruitments
        redirect(solar && can(access.permissions, 'recruitments.review') ? "/app/recruitments/candidatures" : "/app");
    }

    const [recruitments, reviewerCandidates, roles, categories] = await Promise.all([getRecruitments(), getReviewerCandidates(), getMemberRoles(), getCategories()]);

    return (
        <Page title="Recrutements" description="Les annonces publiées sur le site, leurs formulaires, et qui traite leurs candidatures">
            <WorkflowSwitch solar={solar}/>
            {solar && <RecruitmentTabs active="campaigns" manages/>}
            {solar && <CategoryManager categories={categories} candidates={reviewerCandidates}/>}
            <RecruitmentClient initialData={recruitments} reviewerCandidates={reviewerCandidates} categories={categories} roles={roles} solar={solar}/>
        </Page>
    );
}
