// Badges have no backend yet. Honest empty state, no sample badges.
import { NotOpenYet } from "../../components/NotOpenYet";

export const metadata = {
  title: "Badges | Dixlen",
  description: "Badges are not connected on Dixlen yet.",
  robots: { index: false, follow: false },
};


export default function BadgesPage() {
  return (
    <NotOpenYet
      title="Badges are not connected yet"
      text="Badges are not running on Dixlen yet, so nobody has earned any. When they open, yours will show up here."
    />
  );
}
