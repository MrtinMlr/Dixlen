"use client";

// Profile view route behind /@username links (Martin, 2026-12-12):
// the exported 404 page redirects /Dixlen/@name here as
// /u/?username=name, because the static export cannot prerender a
// page per real username. /u/[username] still exists for demo
// profiles; both render the same ProfileClient.

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import ProfileClient from "./[username]/ProfileClient";

function ProfileFromQuery() {
  const searchParams = useSearchParams();
  const username = (searchParams.get("username") ?? "").trim().replace(/^@/, "");
  if (!username) {
    return (
      <div className="dx-card mx-auto max-w-2xl px-4 py-16 text-center">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No profile here
        </h1>
        <p className="mt-2 font-medium text-vk-text-alt dark:text-vk-dark-muted">
          This link does not name a member. Profile links look like
          /@username.
        </p>
      </div>
    );
  }
  return <ProfileClient username={username.toLowerCase()} />;
}

export default function ProfileQueryPage() {
  return (
    <Suspense
      fallback={
        <p className="py-10 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Loading profile…
        </p>
      }
    >
      <ProfileFromQuery />
    </Suspense>
  );
}
