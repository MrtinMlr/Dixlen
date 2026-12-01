// Blog post — demo-only section (see marketplace/page.tsx).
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
      <div className="mx-auto max-w-2xl rounded-xl bg-white px-6 py-16 text-center shadow-vk-card dark:bg-vk-dark-card">
        <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
          No post here
        </h1>
        <p className="mx-auto mt-2 max-w-md font-medium leading-6 text-vk-text-alt">
          There is no blog post with that address on Dixlen.
        </p>
        <Link
          href="/blog"
          className="mt-6 inline-block h-12 rounded-[10px] bg-vk-violet px-5 py-3 text-sm font-semibold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover"
        >
          Back to the blog
        </Link>
      </div>
    );
  }

  return (
    <article className="mx-auto max-w-2xl">
      <p className="text-sm font-semibold text-vk-text-alt">
        <Link href="/blog" className="text-vk-cyan-dark hover:underline">
          Blog
        </Link>
      </p>
      <h1 className="mt-3 text-3xl font-bold leading-10 text-vk-text dark:text-vk-dark-text">
        {post.title}
      </h1>
      <p className="mt-4 flex items-center gap-2 text-sm font-medium text-vk-text-alt">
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
      <div className="mt-6 space-y-4 rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card">
        {post.body.map((para, i) => (
          <p
            key={i}
            className="text-base font-medium leading-7 text-vk-text dark:text-vk-dark-text"
          >
            {para}
          </p>
        ))}
      </div>
      <p className="mt-6 text-center">
        <Link
          href="/blog"
          className="text-sm font-semibold text-vk-cyan-dark hover:underline"
        >
          ← Back to the blog
        </Link>
      </p>
    </article>
  );
}
