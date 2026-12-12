import type { Metadata } from "next";

// Segment title so nested routes (detail/cart/thread pages) do not
// fall back to the bare root title. Login-gated: noindex.
export const metadata: Metadata = {
  title: "Forums | Dixlen",
  description: "Forums are not connected on Dixlen yet; group conversation lives in Messages.",
  robots: { index: false, follow: false },
};

export default function Layout({ children }: { children: React.ReactNode }) {
  return children;
}
