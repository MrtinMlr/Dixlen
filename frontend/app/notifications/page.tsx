// Notifications have no backend endpoint yet (the real backend
// has no /notifications route). Honest empty state, no sample
// activity. Unread messages still show their badge in Messages.
import { NotOpenYet } from "../../components/NotOpenYet";

export default function NotificationsPage() {
  return (
    <NotOpenYet
      title="No notifications yet"
      text="Notifications are not connected yet, so likes and new followers will not show up here for now. New messages still appear in Messages."
      actionHref="/messages"
      actionLabel="Go to Messages"
    />
  );
}
