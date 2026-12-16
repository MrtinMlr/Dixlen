"use client";

// /explore is the name people type; Explore itself lives at /search
// (search pill + reels grid, /discover redirects there too). This
// alias preserves the query so /explore?q=%23tag lands on the same
// search instead of 404ing.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function ExplorePage() {
  const router = useRouter();
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const q = params.get("q");
    router.replace(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  }, [router]);
  return (
    <p role="status" className="py-12 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
      Opening Explore…
    </p>
  );
}
