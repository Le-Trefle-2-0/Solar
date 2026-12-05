import {redirect} from "next/navigation";
import {can, getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {getFinanceData} from "@/app/actions/finance";
import {FinanceView} from "@/components/finance/finance-view";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({title: "Dons et factures", noIndex: true});

export default async function FinancePage({searchParams}: {searchParams: Promise<{annee?: string}>}) {
    const access = await getAccess();
    if (!access || !can(access.permissions, "finance.manage")) redirect("/app");
    const {annee} = await searchParams;
    const data = await getFinanceData(Number(annee) || new Date().getFullYear());
    return (
        <Page title="Dons et factures" description="Les dons reçus avec leurs reçus fiscaux, et les factures de la boutique">
            <FinanceView key={data.year} data={data}/>
        </Page>
    );
}
