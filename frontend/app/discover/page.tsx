"use client";

// /discover merged into Explore (Martin, 2026-12-12 audit2): there
// were two surfaces both called Explore — this route (suggested
// people + latest posts) and /search (search + latest grid). Now
// /search IS Explore, with suggested people included, and this
// route only redirects old links there.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function DiscoverPage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/search");
  }, [router]);
  return (
    <p role="status" className="py-12 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
      Opening Explore…
    </p>
  );
}
