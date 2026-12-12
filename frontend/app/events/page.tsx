// Events have no backend yet. Honest empty state, no sample events.
import { NotOpenYet } from "../../components/NotOpenYet";

export default function EventsPage() {
  return (
    <NotOpenYet
      title="Events are not connected yet"
      text="There are no events on Dixlen yet. When events open, they will show up here."
    />
  );
}
