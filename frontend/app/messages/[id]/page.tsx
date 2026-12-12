// Old per-id thread links. Real conversations live at
// /messages/thread?id=… (ids are created at runtime on the backend,
// so they cannot be prerendered per-id); there are no sample
// threads, so any /messages/<id> link lands here honestly instead
// of showing a fake conversation.
import { NotOpenYet } from "../../../components/NotOpenYet";

export const instant = false;

// Static export: Cache Components requires generateStaticParams to
// return at least one result; this placeholder can never be a real
// conversation id.
export function generateStaticParams() {
  return [{ id: "__none__" }];
}

export default function ThreadPage() {
  return (
    <NotOpenYet
      title="Conversation not found"
      text="This link does not point to one of your conversations. Open Messages to pick a real chat."
      actionHref="/messages"
      actionLabel="Go to Messages"
    />
  );
}
