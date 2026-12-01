import PostDetailClient from "./PostDetailClient";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_POSTS } from "../../../lib/demo-data";

// Post detail pages are per-post runtime pages — never statically
// prerendered.
export const instant = false;

// Static export (demo mode): prerender every demo post from the mock data.
// The "__demo__" fallback below exists because Cache Components requires
// generateStaticParams to return at least one result; it can never be a
// real post id, and at runtime it shows the not-found UI.
export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_POSTS.map((p) => ({ id: p.id }))
    : [{ id: "__demo__" }];
}

// Server wrapper: awaits the dynamic route param (Next 16 requires
// awaiting params in server components) and hands the id to the client
// component, which fetches the post from the API.
export default async function PostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PostDetailClient id={decodeURIComponent(id)} />;
}
