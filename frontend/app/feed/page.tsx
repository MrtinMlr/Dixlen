import { FeedClient } from "../../components/FeedClient";

export const metadata = {
  title: "Feed | Dixlen",
  description: "Your Dixlen feed: posts from people and groups you follow.",
  robots: { index: false, follow: false },
};


// The feed lives at / (login gate, 2026-12-01); /feed is kept for
// older links. It renders the same real feed — in the static export
// a server redirect cannot run, and the Shell guard sends signed-out
// visitors to /login either way.
export default function FeedPage() {
  return <FeedClient q="" />;
}
