// Product detail — demo-only section (see marketplace/page.tsx).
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
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-6 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No product here
        </h1>
        <p className="mx-auto mt-2 max-w-md font-medium leading-6 text-vk-text-alt">
          There is no product with that address on Dixlen.
        </p>
        <Link
          href="/marketplace"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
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
      <p className="text-sm font-semibold text-vk-text-alt">
        <Link href="/marketplace" className="text-vk-cyan-dark hover:underline">
          Marketplace
        </Link>
        {" / "}
        {product.category}
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
          <div
            className={`flex aspect-[16/9] items-center justify-center bg-gradient-to-br ${gradientForKey(product.id)}`}
          >
            <span className="text-6xl font-black tracking-wide text-white">
              {initials(product.name)}
            </span>
          </div>
          <div className="p-7">
            <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
              {product.name}
            </h1>
            <p className="mt-3 text-sm font-medium leading-6 text-vk-text dark:text-vk-dark-text">
              {product.description}
            </p>
            <dl className="mt-5 space-y-2 border-t border-vk-divider pt-5 text-sm font-medium text-vk-text-alt dark:border-vk-dark-border">
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt2">License</dt>
                <dd>{product.license}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt2">Rating</dt>
                <dd>
                  ★ {product.rating.toFixed(1)} · {product.sales} sold
                </dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="font-semibold text-vk-text-alt2">Category</dt>
                <dd>{product.category}</dd>
              </div>
            </dl>
          </div>
        </div>

        <aside className="space-y-4">
          <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
            <p className="text-3xl font-bold text-vk-text dark:text-vk-dark-text">
              {money(product.price)}
            </p>
            <p className="mt-1 text-sm font-medium text-vk-text-alt">
              One-time payment · {product.license}
            </p>
            <button
              type="button"
              onClick={() => {
                addToCart(product.id);
                setAdded(true);
                window.setTimeout(() => setAdded(false), 3000);
              }}
              className="mt-5 flex h-12 w-full items-center justify-center gap-2 rounded-[10px] bg-vk-violet text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
            >
              <IconCart className="h-5 w-5" />
              {added ? "Added to cart" : "Add to cart"}
            </button>
            {added && (
              <p role="status" className="mt-3 text-center text-sm font-semibold text-vk-cyan-dark">
                <Link href="/marketplace/cart" className="underline">
                  View cart
                </Link>
              </p>
            )}
            <p className="mt-4 text-xs font-medium leading-5 text-vk-text-alt2">
              Static preview — checkout is disabled. Buying needs the live
              server.
            </p>
          </section>

          <section className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
            <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
              Sold by
            </h2>
            <Link
              href={`/u/${product.seller_username}`}
              className="mt-4 flex items-center gap-3"
            >
              <Avatar
                username={product.seller_username}
                displayName={product.seller}
              />
              <span>
                <span className="block text-sm font-bold text-vk-text hover:underline dark:text-vk-dark-text">
                  {product.seller}
                </span>
                <span className="block text-xs font-medium text-vk-text-alt">
                  @{product.seller_username}
                </span>
              </span>
            </Link>
          </section>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="mt-8">
          <h2 className="text-lg font-bold text-vk-text dark:text-vk-dark-text">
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
