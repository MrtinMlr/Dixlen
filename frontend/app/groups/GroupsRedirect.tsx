"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Client-side redirect for the static export (server redirect() cannot
// run there). Renders a real link too, so the page is usable without JS
// and the redirect is visible rather than a blank flash.
export function GroupsRedirect() {
  const router = useRouter();
  useEffect(() => {
    router.replace("/messages");
  }, [router]);
  return (
    <div className="mx-auto max-w-2xl rounded-xl bg-white px-6 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        Groups moved to chat
      </h1>
      <p className="mx-auto mt-2 max-w-md font-medium leading-6 text-vk-text-alt">
        Groups now live inside Messages — your group chats are right
        there with your DMs, channels and AI chats.
      </p>
      <Link
        href="/messages"
        className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
      >
        Open messages
      </Link>
    </div>
  );
}
