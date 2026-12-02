// Marketplace home — the shop. Demo-only section: in the normal app
// there is no marketplace backend yet, so it renders "not open yet".
"use client";

import Link from "next/link";
import { useMemo, useState } from "react";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_PRODUCTS, type MarketplaceProduct } from "../../lib/demo-data";
import { addToCart, useCartCount } from "../../lib/demo-cart";
import { Avatar } from "../../components/Avatar";
import { IconCart, IconSearch } from "../../components/icons";
import {
  NotOpenYet,
  PageBanner,
  gradientForKey,
  money,
} from "../../components/DemoSections";

const CATEGORIES = ["All", "Stream UI", "Badges", "Overlays", "Emotes", "Avatars"];

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase();
}

export function ProductTile({
  product,
  onAdded,
}: {
  product: MarketplaceProduct;
  onAdded?: (id: string) => void;
}) {
  return (
    <article className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      <Link
        href={`/marketplace/${product.slug}`}
        className={`flex aspect-[16/9] items-center justify-center bg-gradient-to-br ${gradientForKey(product.id)}`}
        aria-label={product.name}
      >
        <span className="text-4xl font-black tracking-wide text-white">
          {initials(product.name)}
        </span>
      </Link>
      <div className="p-5">
        <Link
          href={`/marketplace/${product.slug}`}
          className="block text-base font-bold leading-6 text-vk-text hover:underline dark:text-vk-dark-text"
        >
          {product.name}
        </Link>
        <p className="mt-1 flex items-center gap-2 text-sm font-medium text-vk-text-alt">
          <Avatar
            username={product.seller_username}
            displayName={product.seller}
            size="sm"
            ring={false}
          />
          <span>
            By{" "}
            <Link
              href={`/u/${product.seller_username}`}
              className="font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {product.seller}
            </Link>
          </span>
        </p>
        <p className="mt-1 text-sm font-medium text-vk-text-alt">
          {product.license} · ★ {product.rating.toFixed(1)} · {product.sales} sold
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
            {money(product.price)}
          </span>
          <button
            type="button"
            onClick={() => {
              addToCart(product.id);
              onAdded?.(product.id);
            }}
            className="flex h-11 items-center gap-2 rounded-[10px] bg-vk-violet px-4 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
          >
            <IconCart className="h-5 w-5" />
            Add to cart
          </button>
        </div>
      </div>
    </article>
  );
}

export default function MarketplacePage() {
  const [query, setQuery] = useState("");
  const [category, setCategory] = useState("All");
  const [added, setAdded] = useState<string | null>(null);
  const cartCount = useCartCount();

  const products = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return DEMO_PRODUCTS.filter(
      (p) =>
        (category === "All" || p.category === category) &&
        (!needle ||
          p.name.toLowerCase().includes(needle) ||
          p.seller.toLowerCase().includes(needle)),
    );
  }, [query, category]);

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="The marketplace isn't open yet"
        text="Creators will be able to sell their work here soon. This page is part of the demo preview."
      />
    );
  }

  return (
    <div>
      <PageBanner
        title="Marketplace"
        subtitle="Digital goods from the community. Prices in USD, regular license."
        art="shop"
      />

      <p
        role="note"
        className="mt-4 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm font-semibold text-amber-800 dark:border-amber-900 dark:bg-amber-950/40 dark:text-amber-300"
      >
        Static preview. Browsing only — buying and checkout need the live
        server.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the marketplace…"
            aria-label="Search the marketplace"
            className="h-12 w-full rounded-xl border border-vk-border bg-white pl-11 pr-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
          />
          <span className="absolute left-3.5 top-1/2 -translate-y-1/2 text-vk-text-alt2">
            <IconSearch className="h-5 w-5" />
          </span>
        </div>
        <Link
          href="/marketplace/cart"
          className="relative flex h-12 items-center gap-2 rounded-[10px] bg-vk-violet px-4 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          <IconCart className="h-5 w-5" />
          Cart
          {cartCount > 0 && (
            <span className="flex h-5 min-w-5 items-center justify-center rounded-full bg-vk-red px-1.5 text-[11px] font-bold text-white">
              {cartCount}
            </span>
          )}
        </Link>
      </div>

      <div className="mt-4 flex flex-wrap gap-2">
        {CATEGORIES.map((c) => (
          <button
            key={c}
            type="button"
            onClick={() => setCategory(c)}
            className={`h-10 rounded-full px-4 text-sm font-bold transition-colors ${
              category === c
                ? "bg-vk-violet text-white shadow-vk-btn-violet"
                : "border border-vk-border bg-white text-vk-text hover:bg-vk-highlight dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
            }`}
          >
            {c}
          </button>
        ))}
      </div>

      {added && (
        <p role="status" className="mt-4 text-sm font-semibold text-vk-cyan-dark">
          Added to your cart —{" "}
          <Link href="/marketplace/cart" className="underline">
            view cart
          </Link>
        </p>
      )}

      {products.length === 0 ? (
        <div className="mt-4 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Nothing matches that search
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm font-medium leading-6 text-vk-text-alt">
            Try a different word or category.
          </p>
        </div>
      ) : (
        <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {products.map((p) => (
            <ProductTile
              key={p.id}
              product={p}
              onAdded={(id) => {
                setAdded(id);
                window.setTimeout(
                  () => setAdded((v) => (v === id ? null : v)),
                  3000,
                );
              }}
            />
          ))}
        </div>
      )}
    </div>
  );
}
