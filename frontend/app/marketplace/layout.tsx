import type { Metadata } from "next";

// Segment title so nested routes (detail/cart/thread pages) do not
// fall back to the bare root title. Login-gated: noindex.
export const metadata: Metadata = {
  title: "Marketplace | Dixlen",
  description: "The Dixlen marketplace is not connected yet.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
