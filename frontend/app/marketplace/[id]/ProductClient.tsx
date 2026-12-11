// Product detail, demo-only section (see marketplace/page.tsx).
"use client";

import Link from "next/link";
import { useState } from "react";
import { IS_DEMO } from "../../../lib/demo";
import { demoProduct, DEMO_PRODUCTS } from "../../../lib/demo-data";
import { addToCart } from "../../../lib/demo-cart";
import { Avatar } from "../../../components/Avatar";
import { IconCart } from "../../../components/icons";
import {
  NotOpenYet,
  gradientForKey,
  money,
} from "../../../components/DemoSections";
import { ProductTile } from "../page";

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w.charAt(0))
    .join("")
    .toUpperCase();
}

export default function ProductClient({ slug }: { slug: string }) {
  const [added, setAdded] = useState(false);

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="The marketplace isn't open yet"
        text="Creators will be able to sell their work here soon. This page is part of the demo preview."
      />
    );
  }

  let product;
  try {
    product = demoProduct(slug);
  } catch {
    return (
      <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
        <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
          No product here
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          There is no product with that address on Dixlen.
        </p>
        <Link
          href="/marketplace"
          className="dx-btn dx-btn-primary mt-6"
        >
          Browse the marketplace
        </Link>
      </div>
    );
  }

  const related = DEMO_PRODUCTS.filter(
    (p) => p.id !== product.id && (p.category === product.category || p.seller_username === product.seller_username),
  ).slice(0, 3);

  return (
    <div>
      <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
        <Link href="/marketplace" className="font-semibold text-vk-violet hover:underline">
          Marketplace
        </Link>
        {" / "}
        {product.category}
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="dx-card overflow-hidden">
          <div
            className={`flex aspect-[16/9] items-center justify-center ${gradientForKey(product.id)}`}
          >
            <span aria-hidden="true" className="text-5xl font-bold text-white">
              {initials(product.name)}
            </span>
          </div>
          <div className="p-5 sm:p-6">
            <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
              {product.name}
            </h1>
            <p className="mt-3 text-[15px] leading-7 text-vk-text dark:text-vk-dark-text">
              {product.description}
            </p>
            <dl className="mt-5 space-y-2 border-t border-vk-divider pt-5 text-sm text-vk-text-alt dark:border-vk-dark-border dark:text-vk-dark-muted">
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt dark:text-vk-dark-muted">License</dt>
                <dd>{product.license}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt dark:text-vk-dark-muted">Rating</dt>
                <dd>
                  ★ {product.rating.toFixed(1)} · {product.sales} sold
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt dark:text-vk-dark-muted">Category</dt>
                <dd>{product.category}</dd>
              </div>
            </dl>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="dx-card p-5 sm:p-6">
            <p className="text-[28px] font-bold leading-8 text-vk-text dark:text-vk-dark-text">
              {money(product.price)}
            </p>
            <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
              One-time payment · {product.license}
            </p>
            <button
              type="button"
              onClick={() => {
                addToCart(product.id);
                setAdded(true);
                window.setTimeout(() => setAdded(false), 3000);
              }}
              className="dx-btn dx-btn-primary mt-5 w-full"
            >
              <IconCart className="h-5 w-5" />
              {added ? "Added to cart" : "Add to cart"}
            </button>
            {added && (
              <p role="status" className="mt-3 text-center text-sm">
                <Link href="/marketplace/cart" className="font-semibold text-vk-violet hover:underline">
                  View cart
                </Link>
              </p>
            )}
            <p className="mt-4 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
              Static preview. Checkout is disabled and buying needs the live server.
            </p>
          </section>

          <section className="dx-card p-5 sm:p-6">
            <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              Sold by
            </h2>
            <Link
              href={`/u/${product.seller_username}`}
              className="mt-3 flex min-h-11 items-center gap-3"
            >
              <Avatar
                username={product.seller_username}
                displayName={product.seller}
                size="sm"
                ring={false}
              />
              <span>
                <span className="block text-sm font-bold text-vk-text hover:underline dark:text-vk-dark-text">
                  {product.seller}
                </span>
                <span className="block text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                  @{product.seller_username}
                </span>
              </span>
            </Link>
          </section>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-8">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            More like this
          </h2>
          <div className="mt-4 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {related.map((p) => (
              <ProductTile key={p.id} product={p} />
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
