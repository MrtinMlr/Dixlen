import type { Metadata } from "next";

// Title for this signed-in route. The page itself is a client
// component, so metadata lives in this segment layout instead.
// Login-gated: noindex, and never in the sitemap.
export const metadata: Metadata = {
  title: "Explore | Dixlen",
  description: "Explore people and posts on Dixlen.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
