// Blog has no backend yet. Honest empty state, no sample articles.
import { NotOpenYet } from "../../components/NotOpenYet";

export const metadata = {
  title: "Blog | Dixlen",
  description: "The Dixlen blog is not connected yet.",
  robots: { index: false, follow: false },
};


export default function BlogPage() {
  return (
    <NotOpenYet
      title="Blog is not connected yet"
      text="Long-form posts are not available on Dixlen yet. For now, everything people share is in the feed."
    />
  );
}
