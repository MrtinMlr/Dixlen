import BlogPostClient from "./BlogPostClient";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_BLOG_POSTS } from "../../../lib/demo-data";

// Blog posts are per-slug runtime pages in the live app; in the demo
// they are prerendered from the mock articles. Unknown slugs 404 on the
// static host; in the normal build they render on demand. The "__demo__"
// fallback below exists because Cache Components requires
// generateStaticParams to return at least one result.
export const instant = false;

export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_BLOG_POSTS.map((b) => ({ slug: b.slug }))
    : [{ slug: "__demo__" }];
}

export default async function BlogPostPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  return <BlogPostClient slug={decodeURIComponent(slug)} />;
}
