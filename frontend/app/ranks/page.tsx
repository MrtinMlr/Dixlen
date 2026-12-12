// Ranks/XP have no backend yet. Honest empty state, no sample
// ladder and no invented points.
import { NotOpenYet } from "../../components/NotOpenYet";

export const metadata = {
  title: "Ranks | Dixlen",
  description: "Ranks are not connected on Dixlen yet.",
  robots: { index: false, follow: false },
};


export default function RanksPage() {
  return (
    <NotOpenYet
      title="Ranks are not connected yet"
      text="XP and ranks are not running on Dixlen yet, so there is no ladder and nobody has points for now."
    />
  );
}
