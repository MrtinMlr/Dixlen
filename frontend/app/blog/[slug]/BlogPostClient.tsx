// Blog post, demo-only section (see marketplace/page.tsx).
"use client";

import Link from "next/link";
import { IS_DEMO } from "../../../lib/demo";
import { demoBlogPost, demoAuthor } from "../../../lib/demo-data";
import { Avatar } from "../../../components/Avatar";
import { NotOpenYet } from "../../../components/DemoSections";

export default function BlogPostClient({ slug }: { slug: string }) {
  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="The blog isn't open yet"
        text="Blog posts need the live server. This page is part of the demo preview."
      />
    );
  }

  let post;
  try {
    post = demoBlogPost(slug);
  } catch {
    return (
      <div className="dx-card mx-auto max-w-xl px-6 py-12 text-center">
        <h1 className="text-xl font-bold text-vk-text dark:text-vk-dark-text">
          No post here
        </h1>
        <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          There is no blog post with that address on Dixlen.
        </p>
        <Link
          href="/blog"
          className="dx-btn dx-btn-primary mt-6"
        >
          Back to the blog
        </Link>
      </div>
    );
  }

  return (
    <article className="mx-auto max-w-[680px]">
      <p className="text-sm">
        <Link href="/blog" className="font-semibold text-vk-violet hover:underline">
          Blog
        </Link>
      </p>
      <h1 className="mt-3 text-[28px] font-bold leading-9 text-vk-text dark:text-vk-dark-text">
        {post.title}
      </h1>
      <p className="mt-4 flex items-center gap-2 border-b border-vk-divider pb-5 text-sm text-vk-text-alt dark:border-vk-dark-border dark:text-vk-dark-muted">
        <Avatar
          username={post.author}
          displayName={demoAuthor(post.author).display_name}
          size="sm"
          ring={false}
        />
        <span>
          <Link
            href={`/u/${post.author}`}
            className="font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
          >
            {demoAuthor(post.author).display_name}
          </Link>
          {" · "}
          {new Date(post.created_at).toLocaleDateString("en-US", {
            month: "short",
            day: "numeric",
            year: "numeric",
          })}
          {" · "}
          {post.minutes} min read
        </span>
      </p>
      <div className="mt-6 space-y-5">
        {post.body.map((para, i) => (
          <p
            key={i}
            className="text-base leading-8 text-vk-text dark:text-vk-dark-text"
          >
            {para}
          </p>
        ))}
      </div>
      <p className="mt-8 border-t border-vk-divider pt-5 dark:border-vk-dark-border">
        <Link href="/blog" className="dx-btn dx-btn-secondary">
          Back to the blog
        </Link>
      </p>
    </article>
  );
}
