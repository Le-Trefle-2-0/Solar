"use client";

import {useSyncExternalStore} from "react";
import {MAX_LINES, MAX_QUANTITY_PER_LINE} from "@/lib/shop";

/**
 * The cart, kept in the visitor's browser only (nothing is sent before they order). What it shows
 * (names, prices) is a reminder: the cart page and the order read them again from the server.
 */

export interface CartItem {
    variantId: string;
    quantity: number;
    slug: string;
    productName: string;
    variantName: string;
    priceCents: number;
    imageFileId: string | null;
}

const KEY = "solar-shop-cart";
const EMPTY: CartItem[] = [];
let cache: {raw: string | null; items: CartItem[]} = {raw: null, items: EMPTY};
const listeners = new Set<() => void>();

function read(): CartItem[] {
    if (typeof window === "undefined") return EMPTY;
    let raw: string | null = null;
    try {
        raw = window.localStorage.getItem(KEY);
    } catch {
        return EMPTY;
    }
    if (raw === cache.raw) return cache.items;
    let items: CartItem[] = EMPTY;
    try {
        const parsed = raw ? JSON.parse(raw) : [];
        if (Array.isArray(parsed)) {
            items = parsed.filter((i): i is CartItem =>
                i && typeof i.variantId === "string" && Number.isInteger(i.quantity) && i.quantity > 0
                && typeof i.productName === "string" && typeof i.priceCents === "number").slice(0, MAX_LINES);
        }
    } catch {
        // Unreadable: an empty cart
    }
    cache = {raw, items};
    return items;
}

function write(items: CartItem[]) {
    try {
        window.localStorage.setItem(KEY, JSON.stringify(items.slice(0, MAX_LINES)));
    } catch {
        // Private browsing without storage: the cart lasts until the page closes
    }
    listeners.forEach(l => l());
}

function subscribe(listener: () => void) {
    listeners.add(listener);
    const onStorage = (e: StorageEvent) => e.key === KEY && listener();
    window.addEventListener("storage", onStorage);
    return () => {
        listeners.delete(listener);
        window.removeEventListener("storage", onStorage);
    };
}

export function useCart(): CartItem[] {
    return useSyncExternalStore(subscribe, read, () => EMPTY);
}

export const cartCount = (items: CartItem[]) => items.reduce((n, i) => n + i.quantity, 0);

export function addToCart(item: Omit<CartItem, "quantity">, quantity: number) {
    const items = [...read()];
    const at = items.findIndex(i => i.variantId === item.variantId);
    if (at >= 0) items[at] = {...items[at], ...item, quantity: Math.min(MAX_QUANTITY_PER_LINE, items[at].quantity + quantity)};
    else items.push({...item, quantity: Math.min(MAX_QUANTITY_PER_LINE, quantity)});
    write(items);
}

export function setCartQuantity(variantId: string, quantity: number) {
    const q = Math.max(0, Math.min(MAX_QUANTITY_PER_LINE, Math.floor(quantity)));
    write(read().flatMap(i => i.variantId !== variantId ? [i] : q > 0 ? [{...i, quantity: q}] : []));
}

/** Prices and names from the server, the latest ones. */
export function refreshCart(update: (item: CartItem) => CartItem | null) {
    write(read().flatMap(i => {
        const next = update(i);
        return next ? [next] : [];
    }));
}

export function clearCart() {
    write([]);
}
