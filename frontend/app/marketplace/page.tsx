// Marketplace has no backend yet. Honest empty state, no sample
// products and no fake cart.
import { NotOpenYet } from "../../components/NotOpenYet";

export default function MarketplacePage() {
  return (
    <NotOpenYet
      title="Marketplace is not connected yet"
      text="Creators cannot sell on Dixlen yet, so there is nothing to buy here. When the marketplace opens, real listings will show up here."
    />
  );
}
