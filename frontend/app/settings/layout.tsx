import type { Metadata } from "next";

// Title for this signed-in route. The page itself is a client
// component, so metadata lives in this segment layout instead.
// Every settings subpage is the same route with a ?section=
// query (see page.tsx), so this metadata and the noindex cover
// the root list and all subpages alike; never in the sitemap.
export const metadata: Metadata = {
  title: "Settings | Dixlen",
  description: "Your Dixlen account settings.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
