// Cart: marketplace has no backend yet, so there is no cart.
// Honest empty state; route kept so old links do not 404.
import { NotOpenYet } from "../../../components/NotOpenYet";

export default function CartPage() {
  return (
    <NotOpenYet
      title="Marketplace is not connected yet"
      text="Selling is not available on Dixlen yet, so there is no cart and nothing to check out."
      actionHref="/marketplace"
      actionLabel="About the marketplace"
    />
  );
}
