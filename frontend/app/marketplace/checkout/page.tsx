// Checkout, demo-only section (see marketplace/page.tsx). There is no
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
    <div className="mx-auto max-w-[640px]">
      <h1 className="text-[22px] font-bold text-vk-text dark:text-vk-dark-text">
        Checkout
      </h1>

      <section className="dx-card mt-4 p-5 sm:p-6">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Order summary
        </h2>
        {lines.length === 0 ? (
          <p className="mt-3 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Your cart is empty.{" "}
            <Link href="/marketplace" className="font-semibold text-vk-violet hover:underline">
              Browse the marketplace
            </Link>
          </p>
        ) : (
          <ul className="mt-4 space-y-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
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

      <section className="dx-card mt-4 p-5 sm:p-6">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Checkout is disabled in this preview
        </h2>
        <p className="mt-2 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          This is a static preview of Dixlen. There is no payment here and
          no order is placed. Checkout will work once the marketplace is
          connected to the live server.
        </p>
        <Link
          href="/marketplace/cart"
          className="dx-btn dx-btn-primary mt-5"
        >
          Back to the cart
        </Link>
      </section>
    </div>
  );
}
