import {notFound, redirect} from "next/navigation";
import {Page} from "@/components/ui";
import {constructMetadata} from "@/lib/metadata";
import {can, getAccess} from "@/lib/userPermissions";
import {AudienceView} from "./view";

export const metadata = constructMetadata({title: "Audience du site", noIndex: true});

/** The public site's visit statistics: pages, sources, journeys, devices. No personal data. */
export default async function AudiencePage() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "management.view_audience")) notFound();
    return (
        <Page title="Audience du site"
              description="Les visites du site public : pages consultées, provenance, parcours et appareils. Sans cookie, sans adresse IP, sans compter les membres connectés.">
            <AudienceView/>
        </Page>
    );
}
