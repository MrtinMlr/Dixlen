import PostDetailClient from "./PostDetailClient";

// Post detail pages are per-post runtime pages, never statically
// prerendered with sample posts.
export const instant = false;

// Static export: Cache Components requires generateStaticParams to
// return at least one result; this placeholder can never be a real
// post id and shows the not-found UI at runtime.
export function generateStaticParams() {
  return [{ id: "__none__" }];
}

export default async function PostPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <PostDetailClient id={decodeURIComponent(id)} />;
}
