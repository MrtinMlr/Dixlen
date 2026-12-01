import ProfileClient from "./ProfileClient";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_USERS } from "../../../lib/demo-data";

// Profiles are per-user runtime pages — never statically prerendered.
// (The shared Header uses usePathname, which blocks prerendering of
// dynamic routes unless the route opts out like this.)
export const instant = false;

// Static export (demo mode): prerender every demo profile from the mock data.
// The "__demo__" fallback below exists because Cache Components requires
// generateStaticParams to return at least one result; it can never be a
// real username, and at runtime it shows the not-found UI.
export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_USERS.map((u) => ({ username: u.username }))
    : [{ username: "__demo__" }];
}

// Server wrapper: awaits the dynamic route param (Next 16 requires
// awaiting params in server components) and hands the username to the
// client component, which fetches the profile from the API.
export default async function ProfilePage({
  params,
}: {
  params: Promise<{ username: string }>;
}) {
  const { username } = await params;
  return <ProfileClient username={decodeURIComponent(username)} />;
}
