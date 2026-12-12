// Product pages have no backend yet. Old product links land on
// the honest empty state instead of sample products.
import { NotOpenYet } from "../../../components/NotOpenYet";

export const instant = false;

// Static export: Cache Components requires at least one result.
export function generateStaticParams() {
  return [{ id: "__none__" }];
}

export default function ProductPage() {
  return (
    <NotOpenYet
      title="Marketplace is not connected yet"
      text="Creators cannot sell on Dixlen yet, so there are no products to view. When the marketplace opens, real listings will show up here."
      actionHref="/marketplace"
      actionLabel="About the marketplace"
    />
  );
}
