"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect } from "react";

// Client-side redirect for the static export (server redirect() cannot
// run there). Sends the visitor to this group's chat in Messages, and
// renders a real link too, so the page is usable without JS.
export function GroupRedirect({ slug }: { slug: string }) {
  const router = useRouter();
  useEffect(() => {
    router.replace(`/messages/group-${slug}`);
  }, [router, slug]);
  return (
    <div className="mx-auto max-w-2xl rounded-xl bg-white px-6 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        This group moved to chat
      </h1>
      <p className="mx-auto mt-2 max-w-md font-medium leading-6 text-vk-text-alt">
        Groups now live inside Messages — this group&apos;s conversation
        is waiting there.
      </p>
      <Link
        href={`/messages/group-${slug}`}
        className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
      >
        Open the group chat
      </Link>
    </div>
  );
}
