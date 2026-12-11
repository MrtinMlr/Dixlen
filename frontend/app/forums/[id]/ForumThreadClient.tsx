// Forum thread, demo-only section (see marketplace/page.tsx). The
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
      <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
        <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
          No thread here
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          There is no forum thread with that address on Dixlen.
        </p>
        <Link
          href="/forums"
          className="dx-btn dx-btn-primary mt-6"
        >
          Back to the forums
        </Link>
      </div>
    );
  }

  const allReplies = [...(replies ?? topic.replies)];

  return (
    <div className="mx-auto max-w-[760px]">
      <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
        <Link href="/forums" className="font-semibold text-vk-violet hover:underline">
          Forums
        </Link>
        {" / "}
        <Link
          href={`/groups/${topic.board_slug}`}
          className="font-semibold text-vk-violet hover:underline"
        >
          {topic.board}
        </Link>
      </p>

      <article className="dx-card mt-4 p-5 sm:p-6">
        <h1 className="text-xl font-bold leading-7 text-vk-text dark:text-vk-dark-text">
          {topic.title}
        </h1>
        <p className="mt-3 flex items-center gap-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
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
        <p className="mt-4 whitespace-pre-wrap text-[15px] leading-7 text-vk-text dark:text-vk-dark-text">
          {topic.body}
        </p>
      </article>

      <h2 className="mt-6 text-base font-bold text-vk-text dark:text-vk-dark-text">
        {allReplies.length} repl{allReplies.length === 1 ? "y" : "ies"}
      </h2>
      {allReplies.length === 0 && (
        <p className="dx-card mt-3 px-6 py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">
          No replies yet. Yours can be the first.
        </p>
      )}
      <div className="dx-card mt-3 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
        {allReplies.map((r, i) => (
          <article
            key={r.id ?? `${r.author}-${i}`}
className="p-5 sm:p-6"
          >
            <p className="flex items-center gap-2 text-sm text-vk-text-alt dark:text-vk-dark-muted">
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
            <p className="mt-3 whitespace-pre-wrap text-[15px] leading-7 text-vk-text dark:text-vk-dark-text">
              {r.body}
            </p>
          </article>
        ))}
      </div>

      <section className="dx-card mt-4 p-5 sm:p-6">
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
            placeholder="Write a reply"
            className="dx-input mt-3 resize-y"
          />
          <button
            type="submit"
            disabled={!replyBody.trim()}
            className="dx-btn dx-btn-primary mt-3"
          >
            Post reply
          </button>
        </form>
        <p className="mt-3 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
          Static preview. Your reply only lives in this browser tab.
        </p>
      </section>
    </div>
  );
}
