"use client";

import {useEffect} from "react";
import {clearCart} from "@/lib/shop-cart";

/** Empties the cart once its order is paid. */
export function ClearCart() {
    useEffect(() => clearCart(), []);
    return null;
}
