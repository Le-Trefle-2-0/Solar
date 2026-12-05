import {redirect} from "next/navigation";
import {can, getAccess} from "@/lib/userPermissions";
import {constructMetadata} from "@/lib/metadata";
import {Page} from "@/components/ui";
import {getShopAdminData} from "@/app/actions/shopAdmin";
import {ShopAdmin} from "@/components/shop/admin/shop-admin";

export const dynamic = "force-dynamic";

export const metadata = constructMetadata({title: "Boutique", noIndex: true});

export default async function ShopAdminPage() {
    const access = await getAccess();
    if (!access || !can(access.permissions, "shop.manage")) redirect("/app");
    const data = await getShopAdminData();
    return (
        <Page title="Boutique" description="Les commandes et les articles de la boutique du site">
            <ShopAdmin initial={data}/>
        </Page>
    );
}
