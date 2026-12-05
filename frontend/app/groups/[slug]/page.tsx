import { redirect } from "next/navigation";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_GROUPS } from "../../../lib/demo-data";
import { GroupRedirect } from "./GroupRedirect";

// Groups moved into chat (2026-12-05): a group page now opens its group
// chat in Messages. Kept as a redirect (same pattern as /groups and
// /feed) so the move is reversible — GroupClient is untouched.
export const instant = false;

// Static export (demo mode): prerender every demo group from the mock
// data. Unknown slugs have no static file and 404 on the static host;
// in the normal build they render on demand. The "__demo__" fallback
// below exists because Cache Components requires generateStaticParams
// to return at least one result; it can never be a real slug, and at
// runtime it shows the not-found UI like any nonexistent group.
export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_GROUPS.map((g) => ({ slug: g.slug }))
    : [{ slug: "__demo__" }];
}

// Server wrapper: awaits the dynamic route param (Next 16 requires
// awaiting params in server components) and hands the slug to the
// client redirect, which sends the visitor to the group's chat.
export default async function GroupPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const decoded = decodeURIComponent(slug);
  if (!IS_DEMO) redirect(`/messages/group-${decoded}`);
  return <GroupRedirect slug={decoded} />;
}
