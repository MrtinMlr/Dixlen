// Blog, demo-only section (see marketplace/page.tsx). Community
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
    <div className="mx-auto max-w-[760px]">
      <PageBanner
        title="Blog"
        subtitle="Longer reads from the community: guides, stories and opinions."
      />

      <div className="dx-card mt-2 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
        {DEMO_BLOG_POSTS.map((b) => (
          <article
            key={b.slug}
className="p-5 sm:p-6"
          >
            <Link
              href={`/blog/${b.slug}`}
              className="text-lg font-bold leading-7 text-vk-text hover:underline dark:text-vk-dark-text"
            >
              {b.title}
            </Link>
            <p className="mt-1.5 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {b.excerpt}
            </p>
            <p className="mt-3 flex items-center gap-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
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
