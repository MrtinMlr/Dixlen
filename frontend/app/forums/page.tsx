// Forums have no backend yet. Honest empty state, no sample topics;
// group conversation lives in Messages today.
import { NotOpenYet } from "../../components/NotOpenYet";

export default function ForumsPage() {
  return (
    <NotOpenYet
      title="Forums are not connected yet"
      text="There are no forum boards on Dixlen yet. Groups and channels already work in Messages."
      actionHref="/groups"
      actionLabel="Go to your groups"
    />
  );
}
