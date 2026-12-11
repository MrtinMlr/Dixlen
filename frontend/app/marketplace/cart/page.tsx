// Cart, demo-only section (see marketplace/page.tsx). The totals use
// the corrected math: the three starter items ($12 + $6 + $26) are
// $44.00, not $60.
"use client";

import Link from "next/link";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_PRODUCTS, cartTotal } from "../../../lib/demo-data";
import {
  clearCart,
  removeFromCart,
  setQty,
  useDemoCart,
} from "../../../lib/demo-cart";
import { NotOpenYet, money } from "../../../components/DemoSections";

export default function CartPage() {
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
  const subtotal = cartTotal(cart);
  const total = subtotal; // No tax, no shipping — digital goods.

  if (lines.length === 0) {
    return (
      <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
        <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
          Your cart is empty
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Add something from the marketplace and it will show up here.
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

  return (
    <div>
      <h1 className="text-[22px] font-bold text-vk-text dark:text-vk-dark-text">
        Shopping cart
      </h1>
      <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        {lines.reduce((a, l) => a + l.qty, 0)} item
        {lines.reduce((a, l) => a + l.qty, 0) === 1 ? "" : "s"} · digital
        goods, no shipping
      </p>

      <div className="mt-4 grid gap-4 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-4">
          {lines.map(({ product, qty }) => (
            <article
              key={product.id}
              className="dx-card flex flex-wrap items-center gap-x-4 gap-y-3 p-4 sm:p-5"
            >
              <Link
                href={`/marketplace/${product.slug}`}
                className="text-[15px] font-bold text-vk-text hover:underline dark:text-vk-dark-text"
              >
                {product.name}
              </Link>
              <span className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
                by {product.seller}
              </span>
              <span className="ml-auto flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setQty(product.id, qty - 1)}
                  aria-label={`Decrease quantity of ${product.name}`}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-vk-border text-base font-bold text-vk-text hover:bg-vk-highlight dark:border-vk-dark-border dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                >
                  −
                </button>
                <span className="w-6 text-center text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  {qty}
                </span>
                <button
                  type="button"
                  onClick={() => setQty(product.id, qty + 1)}
                  aria-label={`Increase quantity of ${product.name}`}
                  className="flex h-11 w-11 items-center justify-center rounded-full border border-vk-border text-base font-bold text-vk-text hover:bg-vk-highlight dark:border-vk-dark-border dark:text-vk-dark-text dark:hover:bg-vk-dark-alt"
                >
                  +
                </button>
              </span>
              <span className="text-base font-bold text-vk-text dark:text-vk-dark-text">
                {money(product.price * qty)}
              </span>
              <button
                type="button"
                onClick={() => removeFromCart(product.id)}
                className="dx-btn dx-btn-danger"
              >
                Remove
              </button>
            </article>
          ))}
          <button
            type="button"
            onClick={clearCart}
            className="dx-btn dx-btn-secondary"
          >
            Clear the cart
          </button>
        </div>

        <aside className="dx-card h-fit p-5 sm:p-6">
          <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
            Order summary
          </h2>
          <dl className="mt-4 space-y-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
            <div className="flex justify-between gap-2">
              <dt>Subtotal</dt>
              <dd className="font-bold text-vk-text dark:text-vk-dark-text">
                {money(subtotal)}
              </dd>
            </div>
            <div className="flex justify-between gap-2">
              <dt>Shipping</dt>
              <dd className="font-bold text-vk-text dark:text-vk-dark-text">
                Free
              </dd>
            </div>
            <div className="flex justify-between gap-2 border-t border-vk-divider pt-3 text-base dark:border-vk-dark-border">
              <dt className="font-bold text-vk-text dark:text-vk-dark-text">
                Total
              </dt>
              <dd className="font-bold text-vk-text dark:text-vk-dark-text">
                {money(total)}
              </dd>
            </div>
          </dl>
          <Link
            href="/marketplace/checkout"
            className="dx-btn dx-btn-primary mt-5 w-full"
          >
            Go to checkout
          </Link>
          <p className="mt-3 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
            Static preview. Checkout is disabled and buying needs the live server.
          </p>
        </aside>
      </div>
    </div>
  );
}
