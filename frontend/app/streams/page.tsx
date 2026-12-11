// Streams, demo-only section (see marketplace/page.tsx). Live streams
// from the demo community, with a viewer count and a note that the
// video itself needs the live server.
"use client";

import Link from "next/link";
import { IS_DEMO } from "../../lib/demo";
import { DEMO_STREAMS, demoAuthor } from "../../lib/demo-data";
import { Avatar } from "../../components/Avatar";
import { IconFilm } from "../../components/icons";
import { NotOpenYet, PageBanner, gradientForKey } from "../../components/DemoSections";

export default function StreamsPage() {
  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Streams aren't open yet"
        text="Live streams need the live server. This page is part of the demo preview."
      />
    );
  }

  const live = DEMO_STREAMS.filter((s) => s.live);
  const offline = DEMO_STREAMS.filter((s) => !s.live);

  return (
    <div className="mx-auto max-w-[960px]">
      <PageBanner
        title="Streams"
        subtitle={`${live.length} live right now. Opening a stream goes to the streamer's profile in this preview.`}
      />

      <h2 className="mt-4 text-base font-bold text-vk-text dark:text-vk-dark-text">
        Live now
      </h2>
      {live.length === 0 && (
        <div className="dx-card mt-3 px-6 py-10 text-center">
          <h3 className="text-base font-bold text-vk-text dark:text-vk-dark-text">Nobody is live</h3>
          <p className="mx-auto mt-2 max-w-md text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
            Live streams will show up here when people start one.
          </p>
          <Link href="/" className="dx-btn dx-btn-primary mt-5">Back to the feed</Link>
        </div>
      )}
      <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {live.map((s) => {
          const name = demoAuthor(s.username).display_name;
          return (
          <article
            key={s.id}
            className="dx-card overflow-hidden"
          >
            <Link
              href={`/u/${s.username}`}
              className={`relative flex aspect-[16/9] items-center justify-center ${gradientForKey(s.id)}`}
              aria-label={`${name}'s stream: ${s.title}`}
            >
              <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-vk-red px-2 py-1 text-[11px] font-bold text-white">
                <span className="h-2 w-2 rounded-full bg-white" />
                Live
              </span>
              <span className="absolute bottom-3 right-3 rounded-md bg-black/60 px-2 py-1 text-xs font-semibold text-white">
                {s.viewers.toLocaleString("en-US")} watching
              </span>
              <IconFilm className="h-9 w-9 text-white" />
            </Link>
            <div className="p-4">
              <Link
                href={`/u/${s.username}`}
                className="block text-[15px] font-bold leading-6 text-vk-text hover:underline dark:text-vk-dark-text"
              >
                {s.title}
              </Link>
              <p className="mt-2 flex items-center gap-2 text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                <Avatar
                  username={s.username}
                  displayName={name}
                  size="sm"
                  ring={false}
                />
                <span>{name}</span>
                <span aria-hidden="true">·</span>
                <span>{s.game}</span>
              </p>
            </div>
          </article>
          );
        })}
      </div>

      {offline.length > 0 && (
        <>
          <h2 className="mt-8 text-base font-bold text-vk-text dark:text-vk-dark-text">
            Offline
          </h2>
          <div className="dx-card mt-3 divide-y divide-vk-divider overflow-hidden dark:divide-vk-dark-border">
            {offline.map((s) => {
              const name = demoAuthor(s.username).display_name;
              return (
                <article
                  key={s.id}
                  className="flex items-center gap-3 px-4 py-3.5 sm:px-5"
                >
                  <Avatar username={s.username} displayName={name} size="sm" ring={false} />
                  <div className="min-w-0">
                    <Link
                      href={`/u/${s.username}`}
                      className="block truncate text-[15px] font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                    >
                      {name}
                    </Link>
                    <p className="truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                      {s.title} · {s.game}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="mt-6 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
        Static preview. The stream video itself needs the live server.
      </p>
    </div>
  );
}
