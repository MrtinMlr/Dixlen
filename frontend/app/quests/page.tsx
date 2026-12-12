// Quests/XP have no backend yet. Honest empty state, no sample
// quests, streaks or XP numbers.
import { NotOpenYet } from "../../components/NotOpenYet";

export default function QuestsPage() {
  return (
    <NotOpenYet
      title="Quests are not connected yet"
      text="XP and quests are not running on Dixlen yet, so there is nothing to complete and no XP to earn here for now."
    />
  );
}
