// Credits have no backend yet. Honest empty state, no sample
// balance or ledger.
import { NotOpenYet } from "../../components/NotOpenYet";

export const metadata = {
  title: "Credits | Dixlen",
  description: "Credits are not connected on Dixlen yet.",
  robots: { index: false, follow: false },
};


export default function CreditsPage() {
  return (
    <NotOpenYet
      title="Credits are not connected yet"
      text="The points wallet is not running on Dixlen yet, so there is no balance and nothing to spend for now."
    />
  );
}
