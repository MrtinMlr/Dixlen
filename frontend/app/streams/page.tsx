// Streams — demo-only section (see marketplace/page.tsx). Live streams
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
    <div>
      <PageBanner
        title="Streams"
        subtitle={`${live.length} live right now. Tap a stream to open the streamer's profile.`}
      />

      <h2 className="mt-6 text-lg font-bold text-vk-text dark:text-vk-dark-text">
        Live now
      </h2>
      <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
        {live.map((s) => {
          const name = demoAuthor(s.username).display_name;
          return (
          <article
            key={s.id}
            className="overflow-hidden rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card"
          >
            <Link
              href={`/u/${s.username}`}
              className={`relative flex aspect-[16/9] items-center justify-center bg-gradient-to-br ${gradientForKey(s.id)}`}
              aria-label={`${name}'s stream: ${s.title}`}
            >
              <span className="absolute left-3 top-3 flex items-center gap-1.5 rounded-md bg-vk-red px-2 py-1 text-[11px] font-black tracking-wide text-white">
                <span className="h-2 w-2 rounded-full bg-white" />
                LIVE
              </span>
              <span className="absolute bottom-3 right-3 rounded-md bg-black/50 px-2 py-1 text-xs font-bold text-white">
                {s.viewers.toLocaleString("en-US")} watching
              </span>
              <IconFilm className="h-10 w-10 text-white" />
            </Link>
            <div className="p-5">
              <Link
                href={`/u/${s.username}`}
                className="block text-base font-bold leading-6 text-vk-text hover:underline dark:text-vk-dark-text"
              >
                {s.title}
              </Link>
              <p className="mt-2 flex items-center gap-2 text-sm font-medium text-vk-text-alt">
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
          <h2 className="mt-8 text-lg font-bold text-vk-text dark:text-vk-dark-text">
            Offline
          </h2>
          <div className="mt-3 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {offline.map((s) => {
              const name = demoAuthor(s.username).display_name;
              return (
                <article
                  key={s.id}
                  className="flex items-center gap-4 rounded-xl bg-white p-5 opacity-70 shadow-vk-card dark:bg-vk-dark-card"
                >
                  <Avatar
                    username={s.username}
                    displayName={name}
                    ring={false}
                  />
                  <div className="min-w-0">
                    <Link
                      href={`/u/${s.username}`}
                      className="block truncate text-base font-bold text-vk-text hover:underline dark:text-vk-dark-text"
                    >
                      {name}
                    </Link>
                    <p className="truncate text-sm font-medium text-vk-text-alt">
                      {s.title} · {s.game}
                    </p>
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}

      <p className="mt-6 text-sm font-medium leading-6 text-vk-text-alt">
        Static preview — the stream video itself needs the live server.
      </p>
    </div>
  );
}
