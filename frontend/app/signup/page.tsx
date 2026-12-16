"use client";

// /signup is the name people type; the real form lives at
// /register. This alias preserves the query (invite ref, next)
// instead of 404ing.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function SignupPage() {
  const router = useRouter();
  useEffect(() => {
    const query = window.location.search;
    router.replace(query ? `/register${query}` : "/register");
  }, [router]);
  return (
    <p
      role="status"
      className="py-12 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted"
    >
      Opening sign up…
    </p>
  );
}
