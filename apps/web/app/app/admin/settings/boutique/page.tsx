import Link from "next/link";
import {constructMetadata} from "@/lib/metadata";
import {requireSettingsSection} from "@/lib/settingsAccess";
import {getShopSettingsData} from "@/app/actions/shopAdmin";
import {shopBaseUrl} from "@/lib/shopServer";
import {SettingsSection} from "@/components/admin/settings/settings-section";
import {ShopSettings} from "@/components/shop/admin/shop-settings";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({title: "Configuration • Boutique", noIndex: true});

export default async function ShopSettingsPage() {
    await requireSettingsSection("boutique");
    const data = await getShopSettingsData();
    return (
        <SettingsSection id="boutique">
            <p className="-mt-3 text-sm text-muted-foreground">
                Les commandes et les articles se gèrent depuis la{" "}
                <Link href="/app/boutique" className="underline underline-offset-2 hover:text-foreground">page Boutique</Link>.
            </p>
            <ShopSettings initial={data} webhookUrl={`${shopBaseUrl()}/api/boutique/helloasso`}/>
        </SettingsSection>
    );
}
