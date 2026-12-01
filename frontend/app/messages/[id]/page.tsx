import ThreadClient from "./ThreadClient";

// Conversation threads are per-id runtime pages — never statically
// prerendered.
export const instant = false;

export default async function ThreadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  return <ThreadClient id={decodeURIComponent(id)} />;
}
