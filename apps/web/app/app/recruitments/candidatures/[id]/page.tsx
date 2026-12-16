import {notFound, redirect} from "next/navigation";
import {usesSolarApplications} from "@/lib/recruitmentWorkflow";
import {Page} from "@/components/ui";
import {constructMetadata} from "@/lib/metadata";
import {can, getAccess} from "@/lib/userPermissions";
import {getApplication} from "@/lib/recruitmentQueries";
import {applicantName, stageOf} from "@/lib/recruitments";
import {ApplicationFile} from "@/components/recruitments/application-file";
import {InterviewPanel} from "@/components/recruitments/interview-panel";
import {InvitePanel} from "@/components/recruitments/invite-panel";

export const metadata = constructMetadata({title: "Candidature", noIndex: true});

/** One application: the answers, its step, the recruiters' notes and what happened to it. */
export default async function ApplicationPage({params}: {params: Promise<{id: string}>}) {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    // Applications still go by e-mail (the switch in Recrutement): these pages wait for it
    if (!await usesSolarApplications()) redirect("/app/recruitments");
    if (!can(access.permissions, "recruitments.manage") && !can(access.permissions, "recruitments.review")) redirect("/app");

    const {id} = await params;
    const application = await getApplication(access, id);
    // Not found, or another recruitment's: the same answer
    if (!application) notFound();
    const kind = stageOf(application.recruitment.stages, application.stage).kind;

    return (
        <Page title={applicantName(application)} description={`Candidature au recrutement « ${application.recruitment.title} »`}
              back={{href: `/app/recruitments/candidatures?recrutement=${application.recruitment.id}`, label: "Candidatures"}}>
            <ApplicationFile application={application} me={access.userId}
                             canErase={can(access.permissions, "recruitments.manage")}
                             interviewPanel={application.withdrawnAt ? null : (
                                 <InterviewPanel interview={application.interview} applicant={applicantName(application)}
                                                 atInterviewStep={kind === "interview"}/>
                             )}
                             invitePanel={kind === "accepted" && !application.withdrawnAt && application.email ? (
                                 <InvitePanel id={application.id} firstName={application.firstName} email={application.email}
                                              role={application.recruitment.memberRole} invitedAt={application.invitedAt}
                                              canInvite={can(access.permissions, "management.manage_accounts")
                                                  && (!application.recruitment.memberRole || can(access.permissions, "roles.manage"))}/>
                             ) : null}/>
        </Page>
    );
}
