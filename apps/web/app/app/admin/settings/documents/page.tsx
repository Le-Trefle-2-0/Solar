import Link from "next/link";
import {constructMetadata} from "@/lib/metadata";
import {requireSettingsSection} from "@/lib/settingsAccess";
import {getBillingConfig} from "@/lib/billingServer";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {BillingSettings} from "@/components/finance/billing-settings";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({title: "Configuration • Factures et reçus", noIndex: true});

export default async function DocumentsSettingsPage() {
    await requireSettingsSection("documents");
    const config = await getBillingConfig();
    return (
        <SettingsSection id="documents">
            <p className="-mt-3 text-sm text-muted-foreground">
                Les documents émis se retrouvent, se téléchargent et s&apos;annulent depuis la{" "}
                <Link href="/app/dons" className="underline underline-offset-2 hover:text-foreground">page Dons et factures</Link>.
            </p>
            <BillingSettings initial={config}/>
        </SettingsSection>
    );
}
