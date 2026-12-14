// Checkout: marketplace has no backend or payments yet.
// Honest empty state; route kept so old links do not 404.
import { NotOpenYet } from "../../../components/NotOpenYet";

export default function CheckoutPage() {
  return (
    <NotOpenYet
      title="Marketplace is not connected yet"
      text="Selling is not available on Dixlen yet and there are no payments, so there is nothing to check out."
      actionHref="/marketplace"
      actionLabel="About the marketplace"
    />
  );
}
