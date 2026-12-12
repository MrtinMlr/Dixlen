// Blog posts have no backend yet. Old post links land on the
// honest empty state instead of sample articles.
import { NotOpenYet } from "../../../components/NotOpenYet";

export const instant = false;

// Static export: Cache Components requires at least one result.
export function generateStaticParams() {
  return [{ slug: "__none__" }];
}

export default function BlogPostPage() {
  return (
    <NotOpenYet
      title="Blog is not connected yet"
      text="Long-form posts are not available on Dixlen yet. For now, everything people share is in the feed."
    />
  );
}
