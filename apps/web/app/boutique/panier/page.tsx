import {constructMetadata} from "@/lib/metadata";
import {ShopShell} from "@/components/shop/shop-shell";
import {CartPage} from "@/components/shop/cart-page";

export const metadata = constructMetadata({title: "Panier - Boutique", noIndex: true});

export default function CartRoute() {
    return (
        <ShopShell>
            <CartPage/>
        </ShopShell>
    );
}
