// Marketplace has no backend yet. Honest empty state, no sample
// products and no fake cart.
import { NotOpenYet } from "../../components/NotOpenYet";

export const metadata = {
  title: "Marketplace | Dixlen",
  description: "The Dixlen marketplace is not connected yet.",
  robots: { index: false, follow: false },
};


export default function MarketplacePage() {
  return (
    <NotOpenYet
      title="Marketplace is not connected yet"
      text="Selling is not available on Dixlen yet: no listings, checkout or payments, so there is nothing to buy here. If someone sells something, ask in a DM and agree on payment and delivery there. When the marketplace opens, real listings will show up here."
      actionHref="/members"
      actionLabel="Find people"
    />
  );
}
