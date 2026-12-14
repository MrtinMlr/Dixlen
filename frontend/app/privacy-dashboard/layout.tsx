import type { Metadata } from "next";

// Signed-in route: noindex, never in the sitemap.
export const metadata: Metadata = {
  title: "Privacy dashboard | Dixlen",
  description: "Which of your chats are end-to-end encrypted, and what metadata exists.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
