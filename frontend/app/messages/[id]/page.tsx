import ThreadClient from "./ThreadClient";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_THREAD_IDS } from "../../../lib/demo-data";

// Conversation threads are per-id runtime pages — never statically
// prerendered.
export const instant = false;

// Static export (demo mode): prerender every demo thread from the mock
// data — DMs plus the group, channel and AI threads that live in
// Messages now. The "__demo__" fallback below exists because Cache
// Components requires generateStaticParams to return at least one
// result; it can never be a real thread id, and at runtime it shows
// the not-found UI.
export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_THREAD_IDS.map((id) => ({ id }))
    : [{ id: "__demo__" }];
}

export default async function ThreadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ThreadClient id={decodeURIComponent(id)} />;
}
