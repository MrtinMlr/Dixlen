import ForumThreadClient from "./ForumThreadClient";
import { IS_DEMO } from "../../../lib/demo";
import { DEMO_TOPICS } from "../../../lib/demo-data";

// Forum threads are per-topic runtime pages in the live app; in the
// demo they are prerendered from the mock topics. Unknown ids 404 on the
// static host; in the normal build they render on demand. The "__demo__"
// fallback below exists because Cache Components requires
// generateStaticParams to return at least one result.
export const instant = false;

export function generateStaticParams() {
  return IS_DEMO
    ? DEMO_TOPICS.map((t) => ({ id: t.id }))
    : [{ id: "__demo__" }];
}

export default async function ForumThreadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ForumThreadClient topicId={decodeURIComponent(id)} />;
}
