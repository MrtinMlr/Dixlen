// Forum threads have no backend yet. Old thread links land on the
// honest empty state instead of sample topics.
import { NotOpenYet } from "../../../components/NotOpenYet";

export const instant = false;

// Static export: Cache Components requires at least one result.
export function generateStaticParams() {
  return [{ id: "__none__" }];
}

export default function ForumThreadPage() {
  return (
    <NotOpenYet
      title="Forums are not connected yet"
      text="There are no forum boards on Dixlen yet. Groups and channels already work in Messages."
      actionHref="/groups"
      actionLabel="Go to your groups"
    />
  );
}
