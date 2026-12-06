// Groups v1 (2026-12-06): a group page is the group's own home —
// channels, rules, members by role — not a redirect to chat. The
// chat link still exists inside the page (GroupHeader), but the group
// itself lives here.
import { DEMO_GROUPS } from "../../../lib/demo-data";
import { IS_DEMO } from "../../../lib/demo";
import GroupClient from "./GroupClient";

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
// client page.
export default async function GroupPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <GroupClient slug={decodeURIComponent(slug)} />;
}
