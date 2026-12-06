"use client";

import { useEffect, useState } from "react";
import { api, ApiError, type PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import { IS_DEMO } from "../lib/demo";
import { DEMO_GROUPS } from "../lib/demo-data";
import {
  addDraft,
  addUserStory,
  removeDraft,
  setCarouselImages,
  useDrafts,
} from "../lib/demo-feed";
import {
  IconCalendar,
  IconCamera,
  IconFilm,
  IconGlobe,
  IconHashtag,
  IconLock,
  IconPen,
  IconPlus,
  IconPoll,
  IconUsers,
  IconX,
} from "./icons";

// One composer for every format (research §7): Text · Photo/Carousel ·
// Short video · Poll · Story · Live · Event. The AUDIENCE PICKER comes
// FIRST — Everyone / Friends / Close Friends / a Group — set before
// writing, not after. Posting into a group (groupId prop, from the
// group page) locks the audience to that group.
//
// What actually works in the demo:
//   Text / Photo / Poll — real posts through the existing mock path
//   (api.createPost); Poll and Short-video extras are attached to the
//   returned post client-side (the API has no poll/video fields yet),
//   so they survive in the feed for the session.
//   Story — lands in the Stories row for the session (no story endpoint
//   yet). Short video — link-based (paste a YouTube link); there is no
//   upload yet, and the composer says so.
//   Live / Event — honest DRAFTS, clearly labelled, never fake posts:
//   no stream is started, nothing is published.

const MAX_BODY = 1000;
const MAX_PHOTOS = 10;

type Format = "text" | "photo" | "video" | "poll" | "story" | "live" | "event";
type Audience = "everyone" | "friends" | "close_friends" | "group";

const FORMATS: { key: Format; label: string; icon: React.ReactNode }[] = [
  { key: "text", label: "Text", icon: <IconPen className="h-5 w-5" /> },
  { key: "photo", label: "Photo", icon: <IconCamera className="h-5 w-5" /> },
  { key: "video", label: "Short video", icon: <IconFilm className="h-5 w-5" /> },
  { key: "poll", label: "Poll", icon: <IconPoll className="h-5 w-5" /> },
  { key: "story", label: "Story", icon: <IconPlus className="h-5 w-5" /> },
  { key: "live", label: "Live", icon: <IconGlobe className="h-5 w-5" /> },
  { key: "event", label: "Event", icon: <IconCalendar className="h-5 w-5" /> },
];

const AUDIENCES: { key: Audience; label: string; icon: React.ReactNode }[] = [
  { key: "everyone", label: "Everyone", icon: <IconGlobe className="h-4 w-4" /> },
  { key: "friends", label: "Friends", icon: <IconUsers className="h-4 w-4" /> },
  { key: "close_friends", label: "Close Friends", icon: <IconLock className="h-4 w-4" /> },
  { key: "group", label: "Group", icon: <IconUsers className="h-4 w-4" /> },
];

const POLL_DURATIONS = [
  { key: "1d", label: "1 day", ms: 86400000 },
  { key: "3d", label: "3 days", ms: 3 * 86400000 },
  { key: "1w", label: "1 week", ms: 7 * 86400000 },
];

const INPUT_CLS =
  "h-12 w-full rounded-xl border border-vk-border bg-white px-4 text-sm font-semibold outline-none placeholder:font-medium placeholder:text-vk-text-alt2 focus:border-vk-violet dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text";

export function Composer({
  onPosted,
  groupId,
}: {
  onPosted: (post: PostView) => void;
  /** Post into this group (API group_id). */
  groupId?: string;
}) {
  const { user, token } = useAuth();
  const [format, setFormat] = useState<Format>("text");
  const [audience, setAudience] = useState<Audience>(
    groupId ? "group" : "everyone",
  );
  const [myGroups, setMyGroups] = useState(
    IS_DEMO ? DEMO_GROUPS.filter((g) => g.is_member) : [],
  );
  const [groupChoice, setGroupChoice] = useState<string>(
    groupId ?? (IS_DEMO ? DEMO_GROUPS.find((g) => g.is_member)?.id ?? "" : ""),
  );
  const [body, setBody] = useState("");
  const [photoUrls, setPhotoUrls] = useState<string[]>([""]);
  const [videoTitle, setVideoTitle] = useState("");
  const [videoUrl, setVideoUrl] = useState("");
  const [pollQuestion, setPollQuestion] = useState("");
  const [pollOptions, setPollOptions] = useState<string[]>(["", ""]);
  const [pollDuration, setPollDuration] = useState("1d");
  const [storyImage, setStoryImage] = useState("");
  const [storyCaption, setStoryCaption] = useState("");
  const [liveTitle, setLiveTitle] = useState("");
  const [eventTitle, setEventTitle] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [eventPlace, setEventPlace] = useState("");
  const [error, setError] = useState("");
  const [posting, setPosting] = useState(false);
  const [justEarned, setJustEarned] = useState(false);
  const [notice, setNotice] = useState("");
  const drafts = useDrafts();

  // Non-demo: the groups I'm a member of, for the audience picker.
  useEffect(() => {
    if (IS_DEMO || !token) return;
    let cancelled = false;
    api
      .groups(token, { limit: 50 })
      .then((res) => {
        if (!cancelled) {
          const mine = res.groups.filter((g) => g.is_member);
          setMyGroups(mine);
          setGroupChoice((prev) => prev || mine[0]?.id || "");
        }
      })
      .catch(() => {
        /* group audience stays unavailable */
      });
    return () => {
      cancelled = true;
    };
  }, [token]);

  // Signed-in only: guests are gated out at the Shell / server feed
  // gate and never reach the composer.
  if (!user || !token) return null;

  const audienceLockedToGroup = Boolean(groupId);
  const chosenGroup = myGroups.find((g) => g.id === groupChoice);
  const audienceLabel =
    audience === "group"
      ? chosenGroup
        ? `Group: ${chosenGroup.name}`
        : "Group"
      : AUDIENCES.find((a) => a.key === audience)?.label ?? "Everyone";

  const reset = () => {
    setBody("");
    setPhotoUrls([""]);
    setVideoTitle("");
    setVideoUrl("");
    setPollQuestion("");
    setPollOptions(["", ""]);
    setStoryImage("");
    setStoryCaption("");
    setLiveTitle("");
    setEventTitle("");
    setEventDate("");
    setEventPlace("");
    setError("");
  };

  const discard = () => {
    reset();
    setNotice("");
  };

  const insertHashtag = () => {
    setBody((prev) => (prev ? `${prev} #` : "#"));
  };

  /** Post Text / Photo / Poll / Short video through the mock path, then
      attach the format extras the API does not store yet. */
  const submitPost = async () => {
    const text = body.trim();
    if (posting) return;
    setError("");
    setPosting(true);
    try {
      const cleanPhotoUrls = photoUrls.map((u) => u.trim()).filter(Boolean);
      const post = await api.createPost(token, {
        // A poll with no context posts its question as the body;
        // PostCard hides the body when it equals the poll question.
        body:
          format === "poll"
            ? text || pollQuestion.trim()
            : text,
        image_url:
          format === "photo" && cleanPhotoUrls.length > 0
            ? cleanPhotoUrls[0]
            : undefined,
        group_id:
          audience === "group" && groupChoice ? groupChoice : groupId,
      });
      // Attachments the API does not store yet — kept on the returned
      // post so the feed renders them this session.
      if (format === "photo" && cleanPhotoUrls.length > 1) {
        setCarouselImages(post.id, cleanPhotoUrls.slice(1));
      }
      if (format === "video") {
        post.media = {
          kind: "video",
          title: videoTitle.trim() || "Short video",
          url: videoUrl.trim(),
        };
      }
      if (format === "poll") {
        post.poll = {
          question: pollQuestion.trim(),
          options: pollOptions
            .map((o) => o.trim())
            .filter(Boolean)
            .map((label) => ({ label, votes: 0 })),
          ends_at: new Date(
            Date.now() +
              (POLL_DURATIONS.find((d) => d.key === pollDuration)?.ms ??
                86400000),
          ).toISOString(),
        };
      }
      post.visibility =
        audience === "everyone"
          ? "public"
          : audience === "group"
            ? "public"
            : audience;
      reset();
      onPosted(post);
      setJustEarned(true);
      window.setTimeout(() => setJustEarned(false), 4000);
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : "Could not post. Try again.",
      );
    } finally {
      setPosting(false);
    }
  };

  const submitStory = () => {
    if (!storyImage.trim()) {
      setError("Paste an image link for your story first.");
      return;
    }
    addUserStory(user.username, storyImage.trim(), storyCaption.trim());
    setStoryImage("");
    setStoryCaption("");
    setError("");
    setNotice(
      "Story added — it shows at the top of the feed for 24 hours (this session in the demo).",
    );
  };

  const submitDraft = () => {
    if (format === "live") {
      if (!liveTitle.trim()) {
        setError("Give your stream a title first.");
        return;
      }
      addDraft("live", liveTitle.trim(), `Audience: ${audienceLabel}`);
      setLiveTitle("");
      setNotice(
        "Live draft saved — no stream has started. Going live isn't available yet.",
      );
    } else {
      if (!eventTitle.trim()) {
        setError("Give your event a title first.");
        return;
      }
      addDraft(
        "event",
        eventTitle.trim(),
        [eventDate, eventPlace].filter(Boolean).join(" · ") ||
          `Audience: ${audienceLabel}`,
      );
      setEventTitle("");
      setEventDate("");
      setEventPlace("");
      setNotice("Event draft saved — it isn't published yet.");
    }
    setError("");
  };

  const canPost =
    format === "text"
      ? body.trim().length > 0
      : format === "photo"
        ? body.trim().length > 0 || photoUrls.some((u) => u.trim())
        : format === "video"
          ? videoUrl.trim().length > 0
          : format === "poll"
            ? pollQuestion.trim().length > 0 &&
              pollOptions.map((o) => o.trim()).filter(Boolean).length >= 2
            : false;
  const actionLabel =
    format === "story"
      ? "Add story"
      : format === "live" || format === "event"
        ? "Save draft"
        : "Post";

  const submit = () => {
    if (format === "story") return submitStory();
    if (format === "live" || format === "event") return submitDraft();
    void submitPost();
  };

  return (
    <section className="rounded-xl bg-white shadow-vk-card dark:bg-vk-dark-card">
      {/* Audience picker — FIRST, before writing. */}
      <div className="border-b border-vk-divider px-5 pb-3 pt-4 dark:border-vk-dark-border sm:px-7">
        <p className="text-xs font-bold uppercase text-vk-text-alt2">
          Who can see this?
        </p>
        <div className="mt-2 flex flex-wrap gap-2">
          {AUDIENCES.map((a) => {
            if (a.key === "group" && audienceLockedToGroup) {
              // Locked to the group this composer posts into.
              return (
                <span
                  key={a.key}
                  className="flex h-9 items-center gap-1.5 rounded-full bg-vk-violet px-3 text-xs font-bold text-white"
                >
                  {a.icon} Group
                </span>
              );
            }
            if (a.key === "group" && myGroups.length === 0) return null;
            const active = audience === a.key;
            return (
              <button
                key={a.key}
                type="button"
                onClick={() => setAudience(a.key)}
                aria-pressed={active}
                className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors ${
                  active
                    ? "bg-vk-violet text-white shadow-vk-btn-violet"
                    : "bg-vk-highlight text-vk-text hover:bg-vk-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
                }`}
              >
                {a.icon}
                {a.label}
              </button>
            );
          })}
        </div>
        {audience === "group" && !audienceLockedToGroup && (
          <select
            value={groupChoice}
            onChange={(e) => setGroupChoice(e.target.value)}
            aria-label="Choose a group"
            className="mt-2 h-10 w-full rounded-xl border border-vk-border bg-white px-3 text-sm font-bold outline-none dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
          >
            {myGroups.map((g) => (
              <option key={g.id} value={g.id}>
                {g.name}
              </option>
            ))}
          </select>
        )}
        {audience === "close_friends" && (
          <p className="mt-2 text-xs font-medium leading-5 text-vk-text-alt">
            Only your Close Friends will see this. Manage the list on your
            profile.
          </p>
        )}
      </div>

      {/* Format picker */}
      <div
        role="tablist"
        aria-label="Post format"
        className="flex flex-wrap gap-2 border-b border-vk-divider px-5 py-3 dark:border-vk-dark-border sm:px-7"
      >
        {FORMATS.map((f) => {
          const active = format === f.key;
          return (
            <button
              key={f.key}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                setFormat(f.key);
                setError("");
                setNotice("");
              }}
              className={`flex h-9 items-center gap-1.5 rounded-full px-3 text-xs font-bold transition-colors ${
                active
                  ? "bg-vk-violet text-white shadow-vk-btn-violet"
                  : "bg-vk-highlight text-vk-text hover:bg-vk-border dark:bg-vk-dark-alt dark:text-vk-dark-text"
              }`}
            >
              {f.icon}
              {f.label}
            </button>
          );
        })}
      </div>

      {/* Format body */}
      <div className="bg-vk-card-alt px-5 py-4 dark:bg-vk-dark-alt sm:px-7">
        {(format === "text" || format === "photo") && (
          <>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={MAX_BODY}
              placeholder={`Hi ${user.display_name ?? user.username}! Share your post here…`}
              aria-label="Write a post"
              className="w-full resize-none bg-transparent text-[15px] font-medium leading-6 text-vk-text outline-none placeholder:font-medium placeholder:text-vk-text-alt2 dark:text-vk-dark-text"
            />
            <p className="pb-1 text-right text-xs font-bold text-vk-text-alt2">
              {MAX_BODY - body.length}/{MAX_BODY}
            </p>
          </>
        )}

        {format === "photo" && (
          <div className="space-y-2 pb-1">
            <p className="text-xs font-bold text-vk-text-alt">
              Photos — up to {MAX_PHOTOS}. The first is the cover; the rest
              appear as a carousel on the post.
            </p>
            {photoUrls.map((url, i) => (
              <div key={i} className="flex gap-2">
                <input
                  type="url"
                  value={url}
                  onChange={(e) =>
                    setPhotoUrls((prev) =>
                      prev.map((u, j) => (j === i ? e.target.value : u)),
                    )
                  }
                  placeholder={
                    i === 0
                      ? "Image URL — paste a link to a photo"
                      : `Photo ${i + 1} URL`
                  }
                  className={INPUT_CLS}
                />
                {photoUrls.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoUrls((prev) => prev.filter((_, j) => j !== i))
                    }
                    aria-label={`Remove photo ${i + 1}`}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted"
                  >
                    <IconX className="h-5 w-5" />
                  </button>
                )}
              </div>
            ))}
            {photoUrls.length < MAX_PHOTOS && (
              <button
                type="button"
                onClick={() => setPhotoUrls((prev) => [...prev, ""])}
                className="flex h-10 items-center gap-1.5 text-sm font-bold text-vk-cyan-dark hover:underline"
              >
                <IconPlus className="h-4 w-4" /> Add another photo
              </button>
            )}
          </div>
        )}

        {format === "video" && (
          <div className="space-y-2 pb-1">
            <p className="text-xs font-bold text-vk-text-alt">
              Short video — link a YouTube video. Uploading video files
              isn&apos;t available yet.
            </p>
            <input
              type="text"
              value={videoTitle}
              maxLength={120}
              onChange={(e) => setVideoTitle(e.target.value)}
              placeholder="Video title"
              className={INPUT_CLS}
            />
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="YouTube link, e.g. https://www.youtube.com/watch?v=…"
              className={INPUT_CLS}
            />
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={2}
              maxLength={MAX_BODY}
              placeholder="Say something about this video (optional)…"
              aria-label="Video description"
              className="w-full resize-none rounded-xl border border-vk-border bg-white px-4 py-3 text-[15px] font-medium leading-6 text-vk-text outline-none placeholder:font-medium placeholder:text-vk-text-alt2 dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
            />
          </div>
        )}

        {format === "poll" && (
          <div className="space-y-2 pb-1">
            <input
              type="text"
              value={pollQuestion}
              maxLength={200}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Ask a question…"
              className={INPUT_CLS}
            />
            {pollOptions.map((opt, i) => (
              <div key={i} className="flex gap-2">
                <input
                  type="text"
                  value={opt}
                  maxLength={100}
                  onChange={(e) =>
                    setPollOptions((prev) =>
                      prev.map((o, j) => (j === i ? e.target.value : o)),
                    )
                  }
                  placeholder={`Option ${i + 1}`}
                  className={INPUT_CLS}
                />
                {pollOptions.length > 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPollOptions((prev) => prev.filter((_, j) => j !== i))
                    }
                    aria-label={`Remove option ${i + 1}`}
                    className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted"
                  >
                    <IconX className="h-5 w-5" />
                  </button>
                )}
              </div>
            ))}
            {pollOptions.length < 4 && (
              <button
                type="button"
                onClick={() => setPollOptions((prev) => [...prev, ""])}
                className="flex h-10 items-center gap-1.5 text-sm font-bold text-vk-cyan-dark hover:underline"
              >
                <IconPlus className="h-4 w-4" /> Add option
              </button>
            )}
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={2}
              maxLength={MAX_BODY}
              placeholder="Say something about this poll (optional)…"
              aria-label="Poll context"
              className="w-full resize-none rounded-xl border border-vk-border bg-white px-4 py-3 text-[15px] font-medium leading-6 text-vk-text outline-none placeholder:font-medium placeholder:text-vk-text-alt2 dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
            />
            <label className="flex items-center gap-2 text-xs font-bold text-vk-text-alt">
              Poll runs for
              <select
                value={pollDuration}
                onChange={(e) => setPollDuration(e.target.value)}
                className="h-9 rounded-lg border border-vk-border bg-white px-2 text-xs font-bold outline-none dark:border-vk-dark-border dark:bg-vk-dark-card dark:text-vk-dark-text"
              >
                {POLL_DURATIONS.map((d) => (
                  <option key={d.key} value={d.key}>
                    {d.label}
                  </option>
                ))}
              </select>
            </label>
          </div>
        )}

        {format === "story" && (
          <div className="space-y-2 pb-1">
            <p className="text-xs font-bold text-vk-text-alt">
              Story — visible for 24 hours in the Stories row, then gone
              unless you save it as a highlight.
            </p>
            <input
              type="url"
              value={storyImage}
              onChange={(e) => setStoryImage(e.target.value)}
              placeholder="Image URL — paste a link to a photo"
              className={INPUT_CLS}
            />
            <input
              type="text"
              value={storyCaption}
              maxLength={120}
              onChange={(e) => setStoryCaption(e.target.value)}
              placeholder="Caption (optional)"
              className={INPUT_CLS}
            />
          </div>
        )}

        {format === "live" && (
          <div className="space-y-2 pb-1">
            <p className="text-xs font-bold text-vk-text-alt">
              Live — streaming isn&apos;t available yet, so this saves a
              draft. Nothing goes live, nothing is published.
            </p>
            <input
              type="text"
              value={liveTitle}
              maxLength={120}
              onChange={(e) => setLiveTitle(e.target.value)}
              placeholder="Stream title, e.g. Cosplay build, live Q&A"
              className={INPUT_CLS}
            />
          </div>
        )}

        {format === "event" && (
          <div className="space-y-2 pb-1">
            <p className="text-xs font-bold text-vk-text-alt">
              Event — saved as a draft for now. It isn&apos;t published and
              nobody is invited yet.
            </p>
            <input
              type="text"
              value={eventTitle}
              maxLength={120}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Event title, e.g. Weekend photo walk"
              className={INPUT_CLS}
            />
            <div className="flex gap-2">
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                aria-label="Event date"
                className={INPUT_CLS}
              />
              <input
                type="text"
                value={eventPlace}
                maxLength={120}
                onChange={(e) => setEventPlace(e.target.value)}
                placeholder="Where?"
                className={INPUT_CLS}
              />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="pb-1 pt-2 text-sm font-bold text-vk-error">
            {error}
          </p>
        )}
        {justEarned && (
          <p className="pb-1 pt-2 text-sm font-bold text-amber-600 dark:text-amber-400">
            +10 points earned!
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="pb-1 pt-2 text-sm font-bold text-emerald-700 dark:text-emerald-400"
          >
            {notice}
          </p>
        )}
      </div>

      {/* Footer */}
      <div className="flex min-h-[76px] items-center justify-between border-t border-vk-divider px-5 dark:border-vk-dark-border sm:px-7">
        <div className="flex items-center">
          {(format === "text" || format === "photo") && (
            <button
              type="button"
              onClick={insertHashtag}
              aria-label="Insert hashtag"
              title="Insert hashtag"
              className="flex h-10 w-10 items-center justify-center rounded-xl text-vk-text-alt2 transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
            >
              <IconHashtag className="h-5 w-5" />
            </button>
          )}
          <span className="ml-1 hidden text-xs font-medium text-vk-text-alt2 sm:block">
            Posting as {audienceLabel}
          </span>
        </div>
        <div className="flex items-center">
          <button
            type="button"
            onClick={discard}
            className="mr-1.5 h-12 w-20 text-sm font-bold text-vk-text-alt2 transition-colors hover:text-vk-text dark:text-vk-dark-muted dark:hover:text-vk-dark-text"
          >
            Discard
          </button>
          <button
            type="button"
            onClick={submit}
            disabled={
              format === "story" || format === "live" || format === "event"
                ? posting
                : !canPost || posting
            }
            className="h-12 min-w-20 rounded-[10px] bg-vk-violet px-4 text-sm font-bold text-white shadow-vk-btn-violet transition-colors hover:bg-vk-violet-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {posting ? "Posting…" : actionLabel}
          </button>
        </div>
      </div>

      {/* Drafts — Live / Event drafts, clearly labelled, never posts. */}
      {drafts.length > 0 && (
        <div className="border-t border-vk-divider px-5 py-4 dark:border-vk-dark-border sm:px-7">
          <h3 className="text-xs font-bold uppercase text-vk-text-alt2">
            Drafts — not published
          </h3>
          <ul className="mt-2 space-y-2">
            {drafts.map((d) => (
              <li
                key={d.id}
                className="flex items-start justify-between gap-3 rounded-xl bg-vk-highlight px-3 py-2.5 dark:bg-vk-dark-alt"
              >
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-vk-text dark:text-vk-dark-text">
                    {d.kind === "live" ? "Live draft: " : "Event draft: "}
                    {d.title}
                  </span>
                  <span className="block truncate text-xs font-medium text-vk-text-alt">
                    {d.detail} ·{" "}
                    {d.kind === "live"
                      ? "No stream has started."
                      : "Nobody has been invited."}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => removeDraft(d.id)}
                  className="shrink-0 text-xs font-bold text-vk-error hover:underline"
                >
                  Delete
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}
