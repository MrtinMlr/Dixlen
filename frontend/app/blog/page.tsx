// Blog — demo-only section (see marketplace/page.tsx). Community
// articles from the demo members.
"use client";

import Link from "next/link";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_BLOG_POSTS, demoAuthor } from "../../lib/demo-data";
import { Avatar } from "../../components/Avatar";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

export default function BlogPage() {
  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="The blog isn't open yet"
        text="Blog posts need the live server. This page is part of the demo preview."
      />
    );
  }

  return (
    <div>
      <PageBanner
        title="Blog"
        subtitle="Longer reads from the community — guides, stories and opinions."
      />

      <div className="mt-4 space-y-4">
        {DEMO_BLOG_POSTS.map((b) => (
          <article
            key={b.slug}
            className="rounded-xl bg-white p-7 shadow-vk-card dark:bg-vk-dark-card"
          >
            <Link
              href={`/blog/${b.slug}`}
              className="text-xl font-bold leading-8 text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {b.title}
            </Link>
            <p className="mt-2 text-sm font-medium leading-6 text-vk-text-alt">
              {b.excerpt}
            </p>
            <p className="mt-4 flex items-center gap-2 text-sm font-medium text-vk-text-alt">
              <Avatar
                username={b.author}
                displayName={demoAuthor(b.author).display_name}
                size="sm"
                ring={false}
              />
              <span>
                <Link
                  href={`/u/${b.author}`}
                  className="font-semibold text-vk-text hover:underline dark:text-vk-dark-text"
                >
                  {demoAuthor(b.author).display_name}
                </Link>
                {" · "}
                {new Date(b.created_at).toLocaleDateString("en-US", {
                  month: "short",
                  day: "numeric",
                  year: "numeric",
                })}
                {" · "}
                {b.minutes} min read
              </span>
            </p>
          </article>
        ))}
      </div>
    </div>
  );
}
