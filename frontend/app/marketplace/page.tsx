// Marketplace home. Demo-only section: in the normal app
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
    <article className="dx-card overflow-hidden">
      <Link
        href={`/marketplace/${product.slug}`}
        className={`flex aspect-[16/9] items-center justify-center ${gradientForKey(product.id)}`}
        aria-label={product.name}
      >
        <span aria-hidden="true" className="text-3xl font-bold text-white">
          {initials(product.name)}
        </span>
      </Link>
      <div className="p-4">
        <Link
          href={`/marketplace/${product.slug}`}
          className="block text-[15px] font-bold leading-6 text-vk-text hover:underline dark:text-vk-dark-text"
        >
          {product.name}
        </Link>
        <p className="mt-1 flex items-center gap-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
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
        <p className="mt-1 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          {product.license} · ★ {product.rating.toFixed(1)} · {product.sales} sold
        </p>
        <div className="mt-4 flex items-center justify-between gap-2">
          <span className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
            {money(product.price)}
          </span>
          <button
            type="button"
            onClick={() => {
              addToCart(product.id);
              onAdded?.(product.id);
            }}
            className="dx-btn dx-btn-primary"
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
        subtitle="Digital goods from the community. Prices in USD."
        art="shop"
      />

      <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Static preview. You can browse and fill a cart, but buying needs the live server.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <div className="relative min-w-0 flex-1">
          <input
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search the marketplace"
            aria-label="Search the marketplace"
            className="dx-input pl-11"
          />
          <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-vk-text-alt2 dark:text-vk-dark-muted2">
            <IconSearch className="h-5 w-5" />
          </span>
        </div>
        <Link
          href="/marketplace/cart"
          className="dx-btn dx-btn-secondary relative"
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

      <div className="mt-3 flex items-center gap-3">
        <label htmlFor="market-category" className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">
          Category
        </label>
        <select
          id="market-category"
          value={category}
          onChange={(e) => setCategory(e.target.value)}
          className="dx-input w-auto min-w-40"
        >
          {CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
      </div>

      {added && (
        <p role="status" className="mt-4 text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
          Added to your cart.{" "}
          <Link href="/marketplace/cart" className="font-semibold text-vk-violet hover:underline">
            view cart
          </Link>
        </p>
      )}

      {products.length === 0 ? (
        <div className="dx-card mt-4 px-6 py-10 text-center">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Nothing matches that search
          </h2>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Try a different word or category.
          </p>
          <button
            type="button"
            onClick={() => { setQuery(""); setCategory("All"); }}
            className="dx-btn dx-btn-primary mt-5"
          >
            Show everything
          </button>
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
