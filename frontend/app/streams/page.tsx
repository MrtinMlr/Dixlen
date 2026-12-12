// Streams have no backend yet. Honest empty state, no sample streams.
import { NotOpenYet } from "../../components/NotOpenYet";

export const metadata = {
  title: "Streams | Dixlen",
  description: "Live streaming is not available on Dixlen yet.",
  robots: { index: false, follow: false },
};


export default function StreamsPage() {
  return (
    <NotOpenYet
      title="Streams are not connected yet"
      text="Live streaming is not available on Dixlen yet. Reels and posts are in the feed."
      actionHref="/reels"
      actionLabel="Watch Reels"
    />
  );
}
