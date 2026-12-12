import { redirect } from "next/navigation";
import { FeedClient } from "../components/FeedClient";
import { IS_DEMO } from "../lib/demo";
import { validSessionToken } from "../lib/server-auth";

export const metadata = {
  title: "Dixlen",
  description: "Dixlen social community: profiles, feed, groups, and messages.",
};


// The feed is signed-in only (Martin, 2026-12-01). In the static
// export there is no server gate: the Shell guard sends signed-out
// visitors to /login and FeedClient loads the latest real posts
// from the backend. No sample content is rendered here any more.
export const instant = false;

export default async function Home({
  searchParams,
}: {
  searchParams: Promise<{ q?: string | string[] }>;
}) {
  if (IS_DEMO) {
    return <FeedClient q="" />;
  }

  const token = await validSessionToken();
  if (!token) redirect("/login");

  const { q: qParam } = await searchParams;
  const q = (Array.isArray(qParam) ? qParam[0] : qParam ?? "").trim();

  return <FeedClient q={q} />;
}
