// Checkout — demo-only section (see marketplace/page.tsx). There is no
// payment here: the demo is a static preview, so this page shows the
// order summary and says plainly that checkout is disabled.
"use client";

import Link from "next/link";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_PRODUCTS, cartTotal } from "../../../lib/demo-data";
import { useDemoCart } from "../../../lib/demo-cart";
import { NotOpenYet, money } from "../../../components/DemoSections";

export default function CheckoutPage() {
  const cart = useDemoCart();

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="The marketplace isn't open yet"
        text="Creators will be able to sell their work here soon. This page is part of the demo preview."
      />
    );
  }

  const lines = cart
    .map((l) => ({
      ...l,
      product: DEMO_PRODUCTS.find((p) => p.id === l.productId),
    }))
    .filter((l): l is typeof l & { product: NonNullable<typeof l.product> } =>
      Boolean(l.product),
    );
  const total = cartTotal(cart);

  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-bold text-vk-text dark:text-vk-dark-text">
        Checkout
      </h1>

      <section className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Order summary
        </h2>
        {lines.length === 0 ? (
          <p className="mt-3 text-sm font-medium leading-6 text-vk-text-alt">
            Your cart is empty.{" "}
            <Link href="/marketplace" className="font-semibold text-vk-cyan-dark hover:underline">
              Browse the marketplace
            </Link>
          </p>
        ) : (
          <ul className="mt-4 space-y-2 text-sm font-medium text-vk-text-alt">
            {lines.map(({ product, qty }) => (
              <li key={product.id} className="flex justify-between gap-2">
                <span>
                  {product.name} × {qty}
                </span>
                <span className="font-bold text-vk-text dark:text-vk-dark-text">
                  {money(product.price * qty)}
                </span>
              </li>
            ))}
          </ul>
        )}
        <div className="mt-4 flex justify-between gap-2 border-t border-vk-divider pt-4 text-base dark:border-vk-dark-border">
          <span className="font-bold text-vk-text dark:text-vk-dark-text">
            Total
          </span>
          <span className="font-bold text-vk-text dark:text-vk-dark-text">
            {money(total)}
          </span>
        </div>
      </section>

      <section className="mt-4 rounded-xl border border-amber-200 bg-amber-50 p-7 dark:border-amber-900 dark:bg-amber-950/40">
        <h2 className="text-base font-bold text-amber-800 dark:text-amber-300">
          Checkout is disabled in this preview
        </h2>
        <p className="mt-2 text-sm font-medium leading-6 text-amber-800 dark:text-amber-300">
          This is a static preview of Dixlen — there is no payment here and
          no order is placed. Checkout will work once the marketplace is
          connected to the live server.
        </p>
        <Link
          href="/marketplace/cart"
          className="mt-5 inline-flex h-12 items-center rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Back to the cart
        </Link>
      </section>
    </div>
  );
}
