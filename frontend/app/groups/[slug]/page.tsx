import GroupClient from "./GroupClient";

// Groups are per-slug runtime pages — never statically prerendered.
export const instant = false;

// Server wrapper: awaits the dynamic route param (Next 16 requires
// awaiting params in server components) and hands the slug to the
// client component, which fetches the group from the API.
export default async function GroupPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <GroupClient slug={decodeURIComponent(slug)} />;
}
