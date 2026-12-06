"use client";

import { useState } from "react";
import { assetUrl } from "../lib/asset";
import {
  createCollection,
  deleteCollection,
  movePostBetweenCollections,
  removePostFromCollection,
  toggleCollectionShared,
  useCollections,
  type DemoCollection,
} from "../lib/demo-identity";
import type { PostView } from "../lib/api";
import { PostCard } from "./PostCard";
import { IconLock, IconPlus } from "./icons";

// Collections — Pinterest-style boards for saved posts. The Saved tab
// shows the collections (cover = first saved post with an image, name,
// count, Shared/Private badge); opening one lists its posts. Saved is
// private: anyone else sees only "Saved is private". On your own
// profile you can create collections, move a post between them, remove
// a post, share/unshare a collection, and delete an empty one. A shared
// collection's link is your profile URL with an anchor to the
// collection, so it opens right here.

function coverFor(
  collection: DemoCollection,
  resolvePost: (id: string) => PostView | undefined,
): string | null {
  for (const id of collection.postIds) {
    const p = resolvePost(id);
    if (!p) continue;
    if (p.image_url) return p.image_url;
    if (p.media?.kind === "photo" && p.media.url) return p.media.url;
    if (p.media?.kind === "gif" && p.media.url) return p.media.url;
  }
  return null;
}

export function CollectionsTab({
  username,
  isOwn,
  resolvePost,
}: {
  username: string;
  isOwn: boolean;
  resolvePost: (id: string) => PostView | undefined;
}) {
  const collections = useCollections(username);
  const [openId, setOpenId] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [showNew, setShowNew] = useState(false);
  const [copied, setCopied] = useState(false);

  if (!isOwn) {
    return (
      <div className="mt-3 rounded-xl bg-white px-6 py-10 text-center shadow-vk-card dark:bg-vk-dark-card">
        <p className="flex items-center justify-center gap-2 text-sm font-bold text-vk-text dark:text-vk-dark-text">
          <IconLock className="h-4 w-4" /> Saved is private
        </p>
        <p className="mx-auto mt-2 max-w-sm text-sm font-medium leading-6 text-vk-text-alt">
          Only {username} can see their saved posts and collections.
        </p>
      </div>
    );
  }

  const open = collections.find((c) => c.id === openId) ?? null;

  const create = () => {
    if (!newName.trim()) return;
    const made = createCollection(username, newName);
    setNewName("");
    setShowNew(false);
    setOpenId(made.id);
  };

  const copyLink = async (collection: DemoCollection) => {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/u/${username}#collection-${collection.id}`,
      );
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      /* clipboard unavailable — nothing to show */
    }
  };

  // -- Open collection: its posts -------------------------------------
  if (open) {
    return (
      <section className="mt-3">
        <div className="flex flex-wrap items-center gap-3 rounded-xl bg-white px-5 py-4 shadow-vk-card dark:bg-vk-dark-card">
          <button
            type="button"
            onClick={() => setOpenId(null)}
            className="text-sm font-bold text-vk-cyan-dark hover:underline"
          >
            ← All collections
          </button>
          <h2
            id={`collection-${open.id}`}
            className="min-w-0 flex-1 truncate text-sm font-bold text-vk-text dark:text-vk-dark-text"
          >
            {open.name}
            <span className="ml-2 font-medium text-vk-text-alt">
              {open.postIds.length} saved
            </span>
          </h2>
          <span
            className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${
              open.shared
                ? "bg-vk-cyan/15 text-vk-cyan-dark"
                : "bg-vk-hover text-vk-text-alt2 dark:bg-vk-dark-alt"
            }`}
          >
            {open.shared ? "Shared" : "Private"}
          </span>
          <button
            type="button"
            onClick={() => toggleCollectionShared(username, open.id)}
            className="text-xs font-bold text-vk-text-alt hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
          >
            {open.shared ? "Make private" : "Share"}
          </button>
          {open.shared && (
            <button
              type="button"
              onClick={() => void copyLink(open)}
              className="text-xs font-bold text-vk-cyan-dark hover:underline"
            >
              {copied ? "Link copied" : "Copy link"}
            </button>
          )}
          {open.postIds.length === 0 && (
            <button
              type="button"
              onClick={() => {
                deleteCollection(username, open.id);
                setOpenId(null);
              }}
              className="text-xs font-bold text-vk-error hover:underline"
            >
              Delete collection
            </button>
          )}
        </div>

        {open.postIds.length === 0 ? (
          <p className="mt-3 rounded-xl bg-white px-6 py-8 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
            Nothing saved here yet — tap ⋯ on any post, then “Save to
            collection”.
          </p>
        ) : (
          <div className="mt-3 space-y-3">
            {open.postIds.map((postId) => {
              const post = resolvePost(postId);
              if (!post) {
                return (
                  <div
                    key={postId}
                    className="flex items-center justify-between rounded-xl bg-white px-5 py-4 shadow-vk-card dark:bg-vk-dark-card"
                  >
                    <p className="text-sm font-medium text-vk-text-alt">
                      A saved post that isn&apos;t in the current feed.
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        removePostFromCollection(username, postId, open.id)
                      }
                      className="text-xs font-bold text-vk-error hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                );
              }
              return (
                <div key={postId}>
                  <PostCard post={post} />
                  <div className="mt-1 flex items-center justify-end gap-3 px-1">
                    <label className="flex items-center gap-1.5 text-xs font-bold text-vk-text-alt">
                      Move to
                      <select
                        value={open.id}
                        onChange={(e) =>
                          movePostBetweenCollections(
                            username,
                            postId,
                            open.id,
                            e.target.value,
                          )
                        }
                        className="h-8 rounded-lg border border-vk-border bg-white px-2 text-xs font-bold outline-none dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
                      >
                        {collections.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <button
                      type="button"
                      onClick={() =>
                        removePostFromCollection(username, postId, open.id)
                      }
                      className="text-xs font-bold text-vk-error hover:underline"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    );
  }

  // -- Collection grid --------------------------------------------------
  return (
    <section className="mt-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
          Saved
          <span className="ml-2 font-medium text-vk-text-alt">
            {collections.reduce((a, c) => a + c.postIds.length, 0)} posts in{" "}
            {collections.length} collection
            {collections.length === 1 ? "" : "s"}
          </span>
        </h2>
        <button
          type="button"
          onClick={() => setShowNew((v) => !v)}
          className="flex items-center gap-1.5 text-sm font-bold text-vk-cyan-dark hover:underline"
        >
          <IconPlus className="h-4 w-4" /> New collection
        </button>
      </div>

      {showNew && (
        <div className="mt-3 flex gap-2 rounded-xl bg-white p-4 shadow-vk-card dark:bg-vk-dark-card">
          <input
            type="text"
            value={newName}
            maxLength={60}
            onChange={(e) => setNewName(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") create();
            }}
            placeholder="Collection name, e.g. Weekend reads"
            className="h-12 min-w-0 flex-1 rounded-xl border border-vk-border bg-vk-card-alt px-4 text-sm font-semibold outline-none placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
          />
          <button
            type="button"
            onClick={create}
            disabled={!newName.trim()}
            className="h-12 shrink-0 rounded-[10px] bg-vk-violet px-5 text-sm font-bold text-white shadow-vk-btn-violet hover:bg-vk-violet-hover disabled:opacity-40"
          >
            Create
          </button>
        </div>
      )}

      {collections.length === 0 ? (
        <p className="mt-3 rounded-xl bg-white px-6 py-8 text-center text-sm font-medium text-vk-text-alt shadow-vk-card dark:bg-vk-dark-card">
          Nothing saved yet — tap ⋯ on any post, then “Save to collection”.
        </p>
      ) : (
        <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
          {collections.map((c) => {
            const cover = coverFor(c, resolvePost);
            return (
              <button
                key={c.id}
                type="button"
                onClick={() => setOpenId(c.id)}
                className="overflow-hidden rounded-xl bg-white text-left shadow-vk-card transition-transform hover:-translate-y-0.5 dark:bg-vk-dark-card"
              >
                <span className="block aspect-[4/3] w-full overflow-hidden bg-vk-highlight dark:bg-vk-dark-alt">
                  {cover ? (
                    <img
                      src={assetUrl(cover)}
                      alt=""
                      aria-hidden="true"
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span className="flex h-full w-full items-center justify-center text-2xl font-black text-vk-text-alt2">
                      {c.name.charAt(0)}
                    </span>
                  )}
                </span>
                <span className="block px-3 pb-3 pt-2">
                  <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                    {c.name}
                  </span>
                  <span className="mt-0.5 block text-xs font-medium text-vk-text-alt">
                    {c.postIds.length} saved ·{" "}
                    {c.shared ? "Shared" : "Private"}
                  </span>
                </span>
              </button>
            );
          })}
        </div>
      )}
    </section>
  );
}
