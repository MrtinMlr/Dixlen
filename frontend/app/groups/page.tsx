import { redirect } from "next/navigation";
import { IS_DEMO } from "../../lib/demo";
import { GroupsRedirect } from "./GroupsRedirect";

// Groups moved into chat (Messages > Groups, 2026-12-05): the directory
// is kept as a redirect so older links do not break, and so the move is
// reversible — GroupClient and the group data are untouched.
//
// DEMO MODE: `redirect()` cannot run in a static export, so the demo
// renders a client-side redirect instead (same pattern as /feed).
export const instant = false;

export default function GroupsPage() {
  if (!IS_DEMO) redirect("/messages");
  return <GroupsRedirect />;
}
