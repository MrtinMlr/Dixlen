import { redirect } from "next/navigation";
import { FeedClient } from "../../components/FeedClient";
import { IS_DEMO } from "../../lib/demo";
import { demoFeedFirstPage } from "../../lib/demo-data";

// The feed moved back to / (login gate, 2026-12-01): /feed is kept as a
// redirect so older links do not break.
//
// DEMO MODE: `redirect()` cannot run in a static export, so the demo
// renders the feed here instead of redirecting.
export default function FeedRedirect() {
  if (IS_DEMO) {
    const feed = demoFeedFirstPage();
    return (
      <FeedClient
        initialPosts={feed.posts}
        initialCursor={
          feed.next_before && feed.next_before_id
            ? { before: feed.next_before, before_id: feed.next_before_id }
            : null
        }
        initialError=""
        q=""
      />
    );
  }
  redirect("/");
}
