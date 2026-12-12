import ProfileClient from "./ProfileClient";

// Profiles are per-user runtime pages — never statically prerendered.
// (The shared Header uses usePathname, which blocks prerendering of
// dynamic routes unless the route opts out like this.)
export const instant = false;

// Static export: Cache Components requires generateStaticParams to
// return at least one result. Real profiles are reached through
// /u/?username=… (see app/u/page.tsx); this placeholder can never be
// a real username and shows the not-found UI at runtime.
export function generateStaticParams() {
  return [{ username: "__profile__" }];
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
