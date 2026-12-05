"use client";

import Link from "next/link";
import {ShoppingBag} from "lucide-react";
import {cartCount, useCart} from "@/lib/shop-cart";

/** Link to the cart, with how many articles it holds; hidden while it is empty. */
export function CartButton({className = ""}: {className?: string}) {
    const count = cartCount(useCart());
    if (!count) return null;
    return (
        <Link href="/boutique/panier" aria-label={`Panier : ${count} article${count > 1 ? "s" : ""}`}
              className={`relative inline-flex size-10 items-center justify-center rounded-md hover:bg-muted ${className}`}>
            <ShoppingBag className="size-5" aria-hidden/>
            <span className="absolute -right-0.5 -top-0.5 flex min-w-5 h-5 items-center justify-center rounded-full bg-primary px-1 text-[11px] font-bold text-primary-foreground">
                {count}
            </span>
        </Link>
    );
}
