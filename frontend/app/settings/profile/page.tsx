"use client";

// /settings/profile deep link: profile editing lives in Settings
// under the edit-profile panel (and on your profile). Redirect to
// the panel instead of 404ing on the path people guess.
import { useRouter } from "next/navigation";
import { useEffect } from "react";

export default function SettingsProfilePage() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/settings#edit-profile");
  }, [router]);
  return (
    <p role="status" className="py-12 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
      Opening profile settings…
    </p>
  );
}
