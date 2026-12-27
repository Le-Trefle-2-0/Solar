import {notFound, redirect} from "next/navigation";
import {Page} from "@/components/ui";
import {constructMetadata} from "@/lib/metadata";
import {can, getAccess} from "@/lib/userPermissions";
import {TeamLoadView} from "./view";

export const metadata = constructMetadata({title: "Charge des équipes", noIndex: true});

/** The team's load in figures, to spot overload: never a name, never a ranking. */
export default async function TeamLoadPage() {
    const access = await getAccess();
    if (!access) redirect("/auth/sign-in");
    if (!can(access.permissions, "management.view_team_load")) notFound();
    return (
        <Page title="Charge des équipes"
              description="Des chiffres d'ensemble pour repérer la surcharge et en parler en équipe : aucun nom, aucun classement.">
            <TeamLoadView/>
        </Page>
    );
}
