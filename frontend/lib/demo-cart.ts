// Demo-mode shopping cart (marketplace preview).
//
// Client-side only: a tiny external store (useSyncExternalStore) backed
// by localStorage, so the cart count in the header and the cart page
// always agree. In the normal build the store is empty and the cart
// icon is hidden — the marketplace is not open yet there.
//
// The demo starts with the three items from the original preview:
// Twitch Stream UI Pack $12 + Gaming Coin Badges Pack $6 + Twitch
// Stream UI Pack · Pro $26 = $44.00.
"use client";

import { useSyncExternalStore } from "react";
import { IS_DEMO } from "./demo";
import { DEMO_CART_INITIAL, DEMO_PRODUCTS } from "./demo-data";

export interface CartLine {
  productId: string;
  qty: number;
}

const CART_KEY = "dixlen_demo_cart";

let lines: CartLine[] = [...DEMO_CART_INITIAL];
let listeners = new Set<() => void>();

function readStored(): CartLine[] | null {
  try {
    const raw = localStorage.getItem(CART_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed.filter(
      (x): x is CartLine =>
        typeof x === "object" &&
        x !== null &&
        typeof (x as CartLine).productId === "string" &&
        DEMO_PRODUCTS.some((p) => p.id === (x as CartLine).productId),
    );
  } catch {
    return null;
  }
}

function emit() {
  listeners.forEach((l) => l());
  try {
    localStorage.setItem(CART_KEY, JSON.stringify(lines));
  } catch {
    /* storage unavailable — cart still works in memory */
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function getSnapshot(): CartLine[] {
  return lines;
}

function getServerSnapshot(): CartLine[] {
  return DEMO_CART_INITIAL;
}

export function useDemoCart() {
  const cart = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
  return cart;
}

export function useCartCount(): number {
  const cart = useDemoCart();
  if (!IS_DEMO) return 0;
  return cart.reduce((a, l) => a + l.qty, 0);
}

export function cartCount(): number {
  if (!IS_DEMO) return 0;
  return lines.reduce((a, l) => a + l.qty, 0);
}

export function addToCart(productId: string) {
  if (!DEMO_PRODUCTS.some((p) => p.id === productId)) return;
  const line = lines.find((l) => l.productId === productId);
  if (line) line.qty += 1;
  else lines = [...lines, { productId, qty: 1 }];
  emit();
}

export function removeFromCart(productId: string) {
  lines = lines.filter((l) => l.productId !== productId);
  emit();
}

export function setQty(productId: string, qty: number) {
  if (qty <= 0) {
    removeFromCart(productId);
    return;
  }
  lines = lines.map((l) => (l.productId === productId ? { ...l, qty } : l));
  emit();
}

export function clearCart() {
  lines = [];
  emit();
}

// Load the stored cart once, on the client (never during prerender, so
// the static HTML always matches the initial demo cart).
if (typeof window !== "undefined" && IS_DEMO) {
  const stored = readStored();
  if (stored) lines = stored;
}
