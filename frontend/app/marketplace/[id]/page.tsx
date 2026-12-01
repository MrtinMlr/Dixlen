import ProductClient from "./ProductClient";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_PRODUCTS } from "../../../lib/demo-data";

// Product pages are per-product runtime pages in the live app; in the
// demo they are prerendered from the mock catalog. Unknown slugs 404 on
// the static host; in the normal build they render on demand. The
// "__demo__" fallback below exists because Cache Components requires
// generateStaticParams to return at least one result.
export const instant = false;

export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_PRODUCTS.map((p) => ({ id: p.slug }))
    : [{ id: "__demo__" }];
}

export default async function ProductPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ProductClient slug={decodeURIComponent(id)} />;
}
