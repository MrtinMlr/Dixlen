// Forum thread — demo-only section (see marketplace/page.tsx). The
// topic, its replies, and a (demo-local) reply box.
"use client";

import Link from "next/link";
import { useState } from "react";
import { IS_DEMO } from "../../../lib/demo";
import { demoAuthor, demoTopic } from "../../../lib/demo-data";
import { timeAgo } from "../../../lib/api";
import { Avatar } from "../../../components/Avatar";
import { NotOpenYet } from "../../../components/DemoSections";

export default function ForumThreadClient({ topicId }: { topicId: string }) {
  const [replyBody, setReplyBody] = useState("");
  const [replies, setReplies] = useState<
    { id: string; author: string; body: string; created_at: string }[] | null
  >(null);

  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Forums aren't open yet"
        text="Forum threads need the live server. This page is part of the demo preview."
      />
    );
  }

  let topic;
  try {
    topic = demoTopic(topicId);
  } catch {
    return (
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-6 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No thread here
        </h1>
        <p className="mx-auto mt-2 max-w-md font-medium leading-6 text-vk-text-alt">
          There is no forum thread with that address on Dixlen.
        </p>
        <Link
          href="/forums"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Back to the forums
        </Link>
      </div>
    );
  }

  const allReplies = [...(replies ?? topic.replies)];

  return (
    <div className="mx-auto max-w-3xl">
      <p className="text-sm font-semibold text-vk-text-alt">
        <Link href="/forums" className="text-vk-cyan-dark hover:underline">
          Forums
        </Link>
        {" / "}
        <Link
          href={`/messages/group-${topic.board_slug}`}
          className="text-vk-cyan-dark hover:underline"
        >
          {topic.board}
        </Link>
      </p>

      <article className="mt-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-bold leading-9 text-vk-text dark:text-vk-dark-text">
          {topic.title}
        </h1>
        <p className="mt-3 flex items-center gap-2 text-sm font-medium text-vk-text-alt">
          <Avatar
            username={topic.author}
            displayName={demoAuthor(topic.author).display_name}
            size="sm"
            ring={false}
          />
          <span>
            <Link
              href={`/u/${topic.author}`}
              className="font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {demoAuthor(topic.author).display_name}
            </Link>
            {" · "}
            {timeAgo(topic.created_at)}
          </span>
        </p>
        <p className="mt-5 whitespace-pre-wrap text-base font-medium leading-7 text-vk-text dark:text-vk-dark-text">
          {topic.body}
        </p>
      </article>

      <h2 className="mt-6 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        {allReplies.length} repl{allReplies.length === 1 ? "y" : "ies"}
      </h2>
      <div className="mt-3 space-y-4">
        {allReplies.map((r, i) => (
          <article
            key={r.id ?? `${r.author}-${i}`}
            className="rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card"
          >
            <p className="flex items-center gap-2 text-sm font-medium text-vk-text-alt">
              <Avatar
                username={r.author}
                displayName={demoAuthor(r.author).display_name}
                size="sm"
                ring={false}
              />
              <span>
                <Link
                  href={`/u/${r.author}`}
                  className="font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
                >
                  {demoAuthor(r.author).display_name}
                </Link>
                {" · "}
                {timeAgo(r.created_at)}
              </span>
            </p>
            <p className="mt-3 whitespace-pre-wrap text-base font-medium leading-7 text-vk-text dark:text-vk-dark-text">
              {r.body}
            </p>
          </article>
        ))}
      </div>

      <section className="mt-6 rounded-xl bg-white p-6 shadow-vk-card dark:bg-vk-dark-card">
        <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
          Reply to this thread
        </h2>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            const body = replyBody.trim();
            if (!body) return;
            setReplies([
              ...allReplies,
              {
                id: `r-local-${Date.now()}`,
                author: "marina",
                body,
                created_at: new Date().toISOString(),
              },
            ]);
            setReplyBody("");
          }}
        >
          <label htmlFor="forum-reply" className="sr-only">
            Your reply
          </label>
          <textarea
            id="forum-reply"
            value={replyBody}
            onChange={(e) => setReplyBody(e.target.value)}
            rows={4}
            maxLength={5000}
            placeholder="Share your thoughts…"
            className="mt-4 w-full resize-y rounded-xl border border-vk-border bg-white px-4 py-3 text-sm font-medium outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
          />
          <button
            type="submit"
            disabled={!replyBody.trim()}
            className="mt-3 h-12 rounded-[10px] bg-vk-violet px-5 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:cursor-not-allowed disabled:opacity-50"
          >
            Post reply
          </button>
        </form>
        <p className="mt-3 text-xs font-medium leading-5 text-vk-text-alt2">
          Static preview — your reply only lives in this browser tab.
        </p>
      </section>
    </div>
  );
}
