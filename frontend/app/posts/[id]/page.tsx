import PostDetailClient from "./PostDetailClient";

// Post detail pages are per-post runtime pages — never statically
// prerendered.
export const instant = false;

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
