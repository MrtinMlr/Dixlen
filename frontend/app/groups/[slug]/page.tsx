// Real groups and channels are conversations: they live in
// Messages, and /groups lists yours. There is no separate public
// group page yet, so old group links land here instead of showing
// a sample group.
import { NotOpenYet } from "../../../components/NotOpenYet";

export const instant = false;

// Static export: Cache Components requires at least one result.
export function generateStaticParams() {
  return [{ slug: "__none__" }];
}

export default function GroupPage() {
  return (
    <NotOpenYet
      title="Groups live in Messages"
      text="Your groups and channels are conversations in Messages. There is no separate public group page yet."
      actionHref="/groups"
      actionLabel="Go to your groups"
    />
  );
}
