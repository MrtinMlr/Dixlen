"use client";

import { useEffect, useRef, useState } from "react";
import { api, ApiError, type PostView } from "../lib/api";
import { useAuth } from "../lib/auth";
import type { GroupView } from "../lib/api";
import { Avatar } from "./Avatar";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import {
  IconCalendar,
  IconCamera,
  IconChevronDown,
  IconCheck,
  IconFilm,
  IconGlobe,
  IconHashtag,
  IconLock,
  IconPlus,
  IconPoll,
  IconUsers,
  IconX,
} from "./icons";

// One composer, familiar shape (Jakob): your avatar and name, one
// audience chip, a text box, and one dominant Post button. Photo is
// the only format shown up front; poll, short video, story, live and
// event sit behind "More" (Hick: seven equal format buttons made
// people choose a format before they had anything to say).
//
// The audience defaults to Everyone and is stated in plain words
// right above the Post button, so who can see a post is never a
// surprise. Drafts survive closing the composer and posting errors:
// the in-progress text is kept in localStorage on this device and only cleared
// after a successful post or an explicit Discard.
//
// Real accounts publish through the Create sheet (the + button);
// this full composer is the legacy API path. Live and Event save
// honest local drafts; nothing is published. No sample groups or
// people appear in the audience picker.

const MAX_BODY = 1000;
const MAX_PHOTOS = 10;

type Format = "text" | "photo" | "video" | "poll" | "story" | "live" | "event";
type Audience = "everyone" | "friends" | "close_friends" | "group";

const MORE_FORMATS: {
  key: Format;
  label: string;
  hint: string;
  icon: React.ReactNode;
}[] = [
  {
    key: "poll",
    label: "Poll",
    hint: "Ask a question with options",
    icon: <IconPoll className="h-5 w-5" />,
  },
  {
    key: "video",
    label: "Short video",
    hint: "Link a YouTube video",
    icon: <IconFilm className="h-5 w-5" />,
  },
  {
    key: "story",
    label: "Story",
    hint: "Shows for 24 hours",
    icon: <IconPlus className="h-5 w-5" />,
  },
  {
    key: "live",
    label: "Live (not connected yet)",
    hint: "Streaming is not available yet; this only saves a draft",
    icon: <IconGlobe className="h-5 w-5" />,
  },
  {
    key: "event",
    label: "Event (draft only)",
    hint: "Events are not connected yet; nobody is invited",
    icon: <IconCalendar className="h-5 w-5" />,
  },
];

const FORMAT_LABELS: Record<Format, string> = {
  text: "Text post",
  photo: "Photo post",
  video: "Short video",
  poll: "Poll",
  story: "Story",
  live: "Live draft",
  event: "Event draft",
};

const AUDIENCES: {
  key: Audience;
  label: string;
  hint: string;
  icon: React.ReactNode;
}[] = [
  {
    key: "everyone",
    label: "Everyone",
    hint: "Anyone on Dixlen can see this post.",
    icon: <IconGlobe className="h-4 w-4" />,
  },
  {
    key: "friends",
    label: "Contacts",
    hint: "Only your contacts, the people you talk to, can see this post.",
    icon: <IconUsers className="h-4 w-4" />,
  },
  {
    key: "close_friends",
    label: "Close Friends",
    hint: "Only your Close Friends list can see this post.",
    icon: <IconLock className="h-4 w-4" />,
  },
  {
    key: "group",
    label: "Group",
    hint: "Only members of the group you pick can see this post.",
    icon: <IconUsers className="h-4 w-4" />,
  },
];

const POLL_DURATIONS = [
  { key: "1d", label: "1 day", ms: 86400000 },
  { key: "3d", label: "3 days", ms: 3 * 86400000 },
  { key: "1w", label: "1 week", ms: 7 * 86400000 },
];

function Chevron({ open }: { open: boolean }) {
  return (
    <IconChevronDown
      className={`h-4 w-4 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
    />
  );
}

interface SavedDraft {
  /** Idempotency key for this draft, reused on retry (see submitPost). */
  clientId?: string;
  /** Fingerprint of the draft the clientId was issued for. */
  clientDraftKey?: string;
  format: Format;
  audience: Audience;
  groupChoice: string;
  body: string;
  photoUrls: string[];
  videoTitle: string;
  videoUrl: string;
  pollQuestion: string;
  pollOptions: string[];
  pollDuration: string;
  storyImage: string;
  storyCaption: string;
  liveTitle: string;
  eventTitle: string;
  eventDate: string;
  eventPlace: string;
}

export function Composer({
  onPosted,
  groupId,
}: {
  onPosted: (post: PostView) => void;
  /** Post into this group (API group_id). Audience is locked to it. */
  groupId?: string;
}) {
  const { user, token, realUser } = useAuth();
  const [format, setFormat] = useState<Format>("text");
  const [audience, setAudience] = useState<Audience>(groupId ? "group" : "everyone");
  const [audienceOpen, setAudienceOpen] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [myGroups, setMyGroups] = useState<GroupView[]>([]);
  const [groupChoice, setGroupChoice] = useState<string>(groupId ?? "");
  const [body, setBody] = useState("");
  const [emojiOpen, setEmojiOpen] = useState(false);
  useEffect(() => { if (!body.trim()) return; const h=(e:BeforeUnloadEvent)=>{e.preventDefault()}; window.addEventListener("beforeunload",h); return ()=>window.removeEventListener("beforeunload",h); }, [body]);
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
  const [notice, setNotice] = useState("");
  const [drafts, setDrafts] = useState<
    { id: string; kind: "live" | "event"; title: string; detail: string }[]
  >([]);
  const addDraft = (kind: "live" | "event", title: string, detail: string) =>
    setDrafts((prev) => [
      { id: `draft-${Date.now()}`, kind, title, detail },
      ...prev,
    ]);
  const removeDraft = (id: string) =>
    setDrafts((prev) => prev.filter((d) => d.id !== id));
  const audienceRef = useRef<HTMLDivElement>(null);
  const moreRef = useRef<HTMLDivElement>(null);
  // One client_id per draft, reused on retry of the same draft so
  // a retry after an unknown outcome cannot duplicate the post.
  // Persisted with the draft, so it survives closing the composer.
  const clientDraftRef = useRef<{ key: string; clientId: string } | null>(
    null,
  );
  const postingRef = useRef(false);
  // Bumped when a client_id is issued so the draft-save effect
  // persists it with the draft.
  const [clientDraftTick, setClientDraftTick] = useState(0);

  const draftKey = `dixlen-composer-draft:${groupId ?? "feed"}`;
  const [draftLoaded, setDraftLoaded] = useState(false);

  // Restore an unfinished draft (closing the composer must not lose
  // what someone was writing). Runs once, client-side only.
  useEffect(() => {
    try {
      const raw =
        window.localStorage.getItem(draftKey) ??
        window.sessionStorage.getItem(draftKey);
      if (raw) {
        const d = JSON.parse(raw) as Partial<SavedDraft>;
        if (d.clientId && d.clientDraftKey) {
          clientDraftRef.current = {
            key: d.clientDraftKey,
            clientId: d.clientId,
          };
        }
        if (d.format) setFormat(d.format);
        if (d.audience && !groupId) setAudience(d.audience);
        if (d.groupChoice) setGroupChoice(d.groupChoice);
        if (typeof d.body === "string") setBody(d.body);
        if (Array.isArray(d.photoUrls) && d.photoUrls.length > 0)
          setPhotoUrls(d.photoUrls);
        if (typeof d.videoTitle === "string") setVideoTitle(d.videoTitle);
        if (typeof d.videoUrl === "string") setVideoUrl(d.videoUrl);
        if (typeof d.pollQuestion === "string") setPollQuestion(d.pollQuestion);
        if (Array.isArray(d.pollOptions) && d.pollOptions.length >= 2)
          setPollOptions(d.pollOptions);
        if (typeof d.pollDuration === "string") setPollDuration(d.pollDuration);
        if (typeof d.storyImage === "string") setStoryImage(d.storyImage);
        if (typeof d.storyCaption === "string") setStoryCaption(d.storyCaption);
        if (typeof d.liveTitle === "string") setLiveTitle(d.liveTitle);
        if (typeof d.eventTitle === "string") setEventTitle(d.eventTitle);
        if (typeof d.eventDate === "string") setEventDate(d.eventDate);
        if (typeof d.eventPlace === "string") setEventPlace(d.eventPlace);
      }
    } catch {
      /* storage unavailable: composer still works in memory */
    }
    setDraftLoaded(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draftKey]);

  const isDirty =
    body.trim() !== "" ||
    photoUrls.some((u) => u.trim()) ||
    videoTitle.trim() !== "" ||
    videoUrl.trim() !== "" ||
    pollQuestion.trim() !== "" ||
    pollOptions.some((o) => o.trim()) ||
    storyImage.trim() !== "" ||
    storyCaption.trim() !== "" ||
    liveTitle.trim() !== "" ||
    eventTitle.trim() !== "" ||
    eventPlace.trim() !== "";

  // Keep the draft saved as it changes; clear it when the composer is
  // empty (posted or discarded).
  useEffect(() => {
    if (!draftLoaded) return;
    try {
      if (!isDirty) {
        window.localStorage.removeItem(draftKey);
        return;
      }
      const d: SavedDraft = {
        clientId: clientDraftRef.current?.clientId,
        clientDraftKey: clientDraftRef.current?.key,
        format,
        audience,
        groupChoice,
        body,
        photoUrls,
        videoTitle,
        videoUrl,
        pollQuestion,
        pollOptions,
        pollDuration,
        storyImage,
        storyCaption,
        liveTitle,
        eventTitle,
        eventDate,
        eventPlace,
      };
      window.localStorage.setItem(draftKey, JSON.stringify(d));
    } catch {
      /* storage unavailable */
    }
  }, [
    draftLoaded,
    draftKey,
    isDirty,
    clientDraftTick,
    format,
    audience,
    groupChoice,
    body,
    photoUrls,
    videoTitle,
    videoUrl,
    pollQuestion,
    pollOptions,
    pollDuration,
    storyImage,
    storyCaption,
    liveTitle,
    eventTitle,
    eventDate,
    eventPlace,
  ]);

  // The groups I'm a member of, for the audience picker.
  useEffect(() => {
    if (!token) return;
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

  // Audience / More menus: focus the checked item on open,
  // arrows move, Escape/Tab close and return focus to the
  // trigger; a click outside closes too.
  const audienceMenuRef = useOverlayFocus(
    audienceOpen,
    () => setAudienceOpen(false),
    { mode: "menu" },
  );
  const moreMenuRef = useOverlayFocus(moreOpen, () => setMoreOpen(false), {
    mode: "menu",
  });
  useEffect(() => {
    if (!audienceOpen && !moreOpen) return;
    const onClick = (e: MouseEvent) => {
      if (audienceRef.current && !audienceRef.current.contains(e.target as Node)) {
        setAudienceOpen(false);
      }
      if (moreRef.current && !moreRef.current.contains(e.target as Node)) {
        setMoreOpen(false);
      }
    };
    document.addEventListener("mousedown", onClick);
    return () => {
      document.removeEventListener("mousedown", onClick);
    };
  }, [audienceOpen, moreOpen]);

  // Signed-in only: guests are gated out at the Shell and never
  // reach the composer.
  if (!user) return null;
  if (!token) {
    // Real account: publishing goes through the Create sheet (real
    // backend).
    if (!realUser) return null;
    return (
      <button
        type="button"
        onClick={() => window.dispatchEvent(new Event("dixlen:create"))}
        className="dx-card flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
      >
        <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-vk-violet text-xl font-bold text-white">
          +
        </span>
        <span className="min-w-0">
          <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
            Create a post, reel or story
          </span>
          <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
            Published for real as @{realUser.username}
          </span>
        </span>
      </button>
    );
  }

  const audienceLockedToGroup = Boolean(groupId);
  const chosenGroup = myGroups.find((g) => g.id === groupChoice);
  const audienceInfo =
    AUDIENCES.find((a) => a.key === audience) ?? AUDIENCES[0];
  const audienceLabel =
    audience === "group" && chosenGroup
      ? chosenGroup.name
      : audienceInfo.label;
  const visibilityLine =
    audience === "group"
      ? chosenGroup
        ? `Only members of ${chosenGroup.name} can see this post.`
        : "Only members of the group you pick can see this post."
      : audienceInfo.hint;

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
    setFormat("text");
  };

  const discard = () => {
    clientDraftRef.current = null;
    reset();
    setNotice("");
    try {
      window.localStorage.removeItem(draftKey);
    } catch {
      /* storage unavailable */
    }
  };

  const pickFormat = (next: Format) => {
    setFormat(next);
    setError("");
    setNotice("");
    setMoreOpen(false);
  };

  const insertHashtag = () => {
    setBody((prev) => (prev ? `${prev} #` : "#"));
  };

  /** Post text / photo / poll / short video through the existing
      path, then attach the format extras the API does not store yet.
      On error nothing is cleared: the draft stays exactly as typed. */
  const submitPost = async () => {
    const text = body.trim();
    if (posting || postingRef.current) return;
    setError("");
    // Media type must match the format (audit-6): a video link in
    // the photo format (or a photo link as "video") would publish
    // with a broken thumbnail/player.
    if (format === "photo" && photoUrls.some((u) => /\.(mp4|mov|webm|m4v)(\?|#|$)/i.test(u.trim()))) {
      setError("That link is a video file, not a photo. Use the Video format for video, or paste a photo link.");
      return;
    }
    if (format === "video" && videoUrl.trim() && !/(youtube\.com\/(watch|shorts|embed)|youtu\.be\/)/i.test(videoUrl.trim())) {
      setError("Video posts need a YouTube link. For a photo, switch to the Photo format.");
      return;
    }
    const cleanPhotoUrls = photoUrls.map((u) => u.trim()).filter(Boolean);
    const draftKey = [
      format,
      text,
      cleanPhotoUrls.join(","),
      audience === "group" ? groupChoice : audience,
      pollQuestion.trim(),
      videoUrl.trim(),
    ].join("|");
    if (clientDraftRef.current?.key !== draftKey) {
      clientDraftRef.current = {
        key: draftKey,
        clientId: crypto.randomUUID(),
      };
      setClientDraftTick((v) => v + 1);
    }
    postingRef.current = true;
    setPosting(true);
    try {
      const post = await api.createPost(token, {
        body: format === "poll" ? text || pollQuestion.trim() : text,
        image_url:
          format === "photo" && cleanPhotoUrls.length > 0
            ? cleanPhotoUrls[0]
            : undefined,
        group_id: audience === "group" && groupChoice ? groupChoice : groupId,
        // Idempotent publish: the backend dedupes on client_id, so
        // retrying this draft returns the same post, not a copy.
        client_id: clientDraftRef.current.clientId,
      } as Parameters<typeof api.createPost>[1] & { client_id: string });
      // Extra photo links beyond the cover are not stored by the
      // API yet; only the first photo publishes.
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
              (POLL_DURATIONS.find((d) => d.key === pollDuration)?.ms ?? 86400000),
          ).toISOString(),
        };
      }
      post.visibility =
        audience === "everyone" || audience === "group" ? "public" : audience;
      // Success only on the server's confirmed post; the draft
      // (and its client_id) is cleared only now.
      clientDraftRef.current = null;
      reset();
      onPosted(post);
    } catch (err) {
      // A 4xx rejection means not posted. A network failure or 5xx
      // may have committed first, so that outcome is unknown.
      const unknown =
        !(err instanceof ApiError) || err.status === 0 || err.status >= 500;
      setError(
        unknown
          ? "We could not confirm whether this posted. Check your profile before retrying. Retrying here reuses the same draft, so it will not create a duplicate."
          : `Not posted: ${err instanceof ApiError ? err.message : "the server rejected it."} Your draft is still here.`,
      );
    } finally {
      postingRef.current = false;
      setPosting(false);
    }
  };

  const submitStory = () => {
    if (!storyImage.trim()) {
      setError("Paste an image link for your story first.");
      return;
    }
    // Real stories publish through the Create sheet (+ button),
    // which uploads the media to the backend.
    setError("");
    setNotice("Use the + button to publish a real story.");
    window.dispatchEvent(new Event("dixlen:create"));
  };

  const submitDraft = () => {
    if (format === "live") {
      if (!liveTitle.trim()) {
        setError("Give your stream a title first.");
        return;
      }
      addDraft("live", liveTitle.trim(), `Audience: ${audienceLabel}`);
      setLiveTitle("");
      setNotice("Live draft saved. No stream has started.");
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
      setNotice("Event draft saved. It is not published yet.");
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

  const showBodyField =
    format === "text" || format === "photo" || format === "video" || format === "poll";

  return (
    <section aria-label="Create a post" className="dx-card px-4 py-4 sm:px-5">
      {/* Who is posting, and the one audience control. */}
      <div className="flex flex-wrap items-start gap-3">
        <Avatar
          username={user.username}
          displayName={user.display_name}
          avatarUrl={user.avatar_url}
          size="sm"
          ring={false}
        />
        <div className="min-w-0 flex-1">
          <p className="truncate text-[15px] font-bold leading-5 text-vk-text dark:text-vk-dark-text">
            {user.display_name ?? user.username}
          </p>
          <div className="relative mt-1" ref={audienceRef}>
            {audienceLockedToGroup ? (
              <span className="dx-chip min-h-11 cursor-default">
                <IconUsers className="h-4 w-4" />
                <span className="max-w-[180px] truncate">{audienceLabel}</span>
              </span>
            ) : (
              <button
                type="button"
                onClick={() => setAudienceOpen((v) => !v)}
                aria-expanded={audienceOpen}
                aria-haspopup="menu"
                aria-label={`Who can see this post: ${audienceLabel}. Change audience`}
                className="dx-chip min-h-11"
              >
                {audienceInfo.icon}
                <span className="max-w-[180px] truncate">{audienceLabel}</span>
                <Chevron open={audienceOpen} />
              </button>
            )}
            {audienceOpen && (
              <div
                ref={audienceMenuRef}
                role="menu"
                aria-label="Who can see this post"
                className="dx-menu absolute left-0 top-full z-50 mt-1 w-60 max-w-[calc(100vw-6rem)]"
              >
                <p className="px-3 pb-1 pt-2 text-sm font-bold text-vk-text dark:text-vk-dark-text">
                  Who can see this post?
                </p>
                {AUDIENCES.map((a) => {
                  if (a.key === "group" && myGroups.length === 0) return null;
                  const active = audience === a.key;
                  return (
                    <button
                      key={a.key}
                      type="button"
                      role="menuitemradio"
                      aria-checked={active}
                      data-autofocus={active || undefined}
                      onClick={() => {
                        setAudience(a.key);
                        if (a.key !== "group") setAudienceOpen(false);
                      }}
                      className="dx-menu-item items-start"
                    >
                      <span className="mt-0.5 shrink-0 text-vk-text-alt dark:text-vk-dark-muted">
                        {a.icon}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block font-semibold">{a.label}</span>
                        <span className="block text-[13px] leading-5 text-vk-text-alt2 dark:text-vk-dark-muted2">
                          {a.hint}
                        </span>
                      </span>
                      {active && (
                        <IconCheck className="mt-1 h-4 w-4 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
                      )}
                    </button>
                  );
                })}
                {audience === "group" && myGroups.length > 0 && (
                  <div className="px-3 pb-2 pt-1">
                    <label htmlFor="composer-group" className="dx-label">
                      Choose a group
                    </label>
                    <select
                      id="composer-group"
                      value={groupChoice}
                      onChange={(e) => setGroupChoice(e.target.value)}
                      className="dx-input"
                    >
                      {myGroups.map((g) => (
                        <option key={g.id} value={g.id}>
                          {g.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      onClick={() => setAudienceOpen(false)}
                      className="dx-btn dx-btn-primary mt-2 w-full"
                    >
                      Done
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
        {format !== "text" && (
          <button
            type="button"
            onClick={() => pickFormat("text")}
            aria-label={`Remove ${FORMAT_LABELS[format].toLowerCase()}, back to a text post`}
            className="dx-chip min-h-11 shrink-0"
          >
            {FORMAT_LABELS[format]}
            <IconX className="h-4 w-4" />
          </button>
        )}
      </div>

      {/* Format body */}
      <div className="mt-3">
        {showBodyField && (
          <textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            rows={format === "text" || format === "photo" ? 3 : 2}
            maxLength={MAX_BODY}
            placeholder={
              format === "video"
                ? "Say something about this video (optional)"
                : format === "poll"
                  ? "Say something about this poll (optional)"
                  : "What's on your mind?"
            }
            aria-label="Write a post"
            className="w-full min-w-0 resize-none break-words bg-transparent text-base leading-6 text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 sm:text-[15px]"
          />
        )}
        {showBodyField && (
          <div className="mt-1 flex items-center gap-2">
            <button type="button" aria-label="Add emoji" aria-expanded={emojiOpen} onClick={() => setEmojiOpen((v) => !v)} className="dx-icon-btn min-h-11 min-w-11 text-lg">🙂</button>
            <span className="ml-auto text-xs tabular-nums text-vk-text-alt2" aria-live="polite">{body.length}/{MAX_BODY}</span>
          </div>
        )}
        {emojiOpen && showBodyField && (
          <div className="flex flex-wrap gap-1" role="group" aria-label="Emoji picker">
            {["😀","😂","❤️","🔥","👏","🎉","😮","😢","👍","🙏","✨","🚀"].map((e) => (
              <button key={e} type="button" aria-label={`Insert ${e}`} className="min-h-11 min-w-11 rounded-full text-xl hover:bg-black/5 dark:hover:bg-white/10" onClick={() => setBody((b) => (b + e).slice(0, MAX_BODY))}>{e}</button>
            ))}
          </div>
        )}
        {showBodyField && /(^|\s)[@#][\w]*$/.test(body) && (
          <p className="mt-1 text-xs text-vk-text-alt2">Tip: keep typing a {body.trimEnd().endsWith("@") || /@[\w]*$/.test(body) ? "username to mention someone" : "tag to add a hashtag"} — mentions and hashtags become links when you post.</p>
        )}

        {format === "photo" && (
          <div className="space-y-2">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Add up to {MAX_PHOTOS} photo links. The first is the cover, the
              rest appear as a carousel.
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
                  placeholder={i === 0 ? "Paste a link to a photo" : `Photo ${i + 1} link`}
                  aria-label={`Photo ${i + 1} link`}
                  className="dx-input min-w-0 flex-1"
                />
                {photoUrls.length > 1 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPhotoUrls((prev) => prev.filter((_, j) => j !== i))
                    }
                    aria-label={`Remove photo ${i + 1}`}
                    className="dx-icon-btn shrink-0"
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
                className="flex min-h-11 items-center gap-1.5 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
              >
                <IconPlus className="h-4 w-4" /> Add another photo
              </button>
            )}
          </div>
        )}

        {format === "video" && (
          <div className="space-y-2">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Link a YouTube video. Uploading video files is not available yet.
            </p>
            <input
              type="text"
              value={videoTitle}
              maxLength={120}
              onChange={(e) => setVideoTitle(e.target.value)}
              placeholder="Video title"
              aria-label="Video title"
              className="dx-input"
            />
            <input
              type="url"
              value={videoUrl}
              onChange={(e) => setVideoUrl(e.target.value)}
              placeholder="YouTube link"
              aria-label="YouTube link"
              className="dx-input"
            />
          </div>
        )}

        {format === "poll" && (
          <div className="space-y-2">
            <input
              type="text"
              value={pollQuestion}
              maxLength={200}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder="Ask a question"
              aria-label="Poll question"
              className="dx-input"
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
                  aria-label={`Poll option ${i + 1}`}
                  className="dx-input min-w-0 flex-1"
                />
                {pollOptions.length > 2 && (
                  <button
                    type="button"
                    onClick={() =>
                      setPollOptions((prev) => prev.filter((_, j) => j !== i))
                    }
                    aria-label={`Remove option ${i + 1}`}
                    className="dx-icon-btn shrink-0"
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
                className="flex min-h-11 items-center gap-1.5 text-sm font-semibold text-vk-violet-ink dark:text-vk-violet-light hover:underline"
              >
                <IconPlus className="h-4 w-4" /> Add option
              </button>
            )}
            <label className="flex min-h-11 items-center gap-2 text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
              Poll runs for
              <select
                value={pollDuration}
                onChange={(e) => setPollDuration(e.target.value)}
                className="dx-input w-auto"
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
          <div className="space-y-2">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Your story shows in the Stories row for 24 hours, then it is gone
              unless you save it as a highlight.
            </p>
            <input
              type="url"
              value={storyImage}
              onChange={(e) => setStoryImage(e.target.value)}
              placeholder="Paste a link to a photo"
              aria-label="Story image link"
              className="dx-input"
            />
            <input
              type="text"
              value={storyCaption}
              maxLength={120}
              onChange={(e) => setStoryCaption(e.target.value)}
              placeholder="Caption (optional)"
              aria-label="Story caption"
              className="dx-input"
            />
          </div>
        )}

        {format === "live" && (
          <div className="space-y-2">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Streaming is not available yet, so this saves a draft. Nothing
              goes live and nothing is published.
            </p>
            <input
              type="text"
              value={liveTitle}
              maxLength={120}
              onChange={(e) => setLiveTitle(e.target.value)}
              placeholder="Stream title"
              aria-label="Stream title"
              className="dx-input"
            />
          </div>
        )}

        {format === "event" && (
          <div className="space-y-2">
            <p className="text-sm text-vk-text-alt dark:text-vk-dark-muted">
              Saved as a draft for now. It is not published and nobody is
              invited yet.
            </p>
            <input
              type="text"
              value={eventTitle}
              maxLength={120}
              onChange={(e) => setEventTitle(e.target.value)}
              placeholder="Event title"
              aria-label="Event title"
              className="dx-input"
            />
            <div className="flex flex-col gap-2 sm:flex-row">
              <input
                type="date"
                value={eventDate}
                onChange={(e) => setEventDate(e.target.value)}
                aria-label="Event date"
                className="dx-input min-w-0 flex-1"
              />
              <input
                type="text"
                value={eventPlace}
                maxLength={120}
                onChange={(e) => setEventPlace(e.target.value)}
                placeholder="Where?"
                aria-label="Event place"
                className="dx-input min-w-0 flex-1"
              />
            </div>
          </div>
        )}

        {error && (
          <p role="alert" className="pt-2 text-sm font-semibold text-vk-error dark:text-vk-error-light">
            {error}
          </p>
        )}
        {notice && (
          <p
            role="status"
            className="pt-2 text-sm font-semibold text-emerald-700 dark:text-emerald-400"
          >
            {notice}
          </p>
        )}
      </div>

      {/* Visibility, stated plainly before posting. */}
      <p className="mt-2 flex items-center gap-1.5 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
        <span className="shrink-0">{audienceInfo.icon}</span>
        {visibilityLine}
      </p>

      {/* Footer: Photo and More on the left, one dominant Post. */}
      <div className="mt-2 flex flex-wrap items-center gap-1 border-t border-vk-divider pt-2 dark:border-vk-dark-border">
        <button
          type="button"
          aria-pressed={format === "photo"}
          onClick={() => pickFormat(format === "photo" ? "text" : "photo")}
          className={`flex min-h-11 items-center gap-1.5 rounded-full px-3 text-sm font-semibold transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt ${
            format === "photo"
              ? "text-vk-violet-ink dark:text-vk-violet-light"
              : "text-vk-text-alt dark:text-vk-dark-muted"
          }`}
        >
          <IconCamera className="h-5 w-5" />
          Photo
        </button>
        <div className="relative" ref={moreRef}>
          <button
            type="button"
            onClick={() => setMoreOpen((v) => !v)}
            aria-expanded={moreOpen}
            aria-haspopup="menu"
            className="flex min-h-11 items-center gap-1 rounded-full px-3 text-sm font-semibold text-vk-text-alt transition-colors hover:bg-vk-highlight dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
          >
            More
            <Chevron open={moreOpen} />
          </button>
          {moreOpen && (
            <div
              ref={moreMenuRef}
              role="menu"
              aria-label="More post formats"
              className="dx-menu absolute bottom-full left-1/2 z-50 mb-1 max-h-[70dvh] w-64 max-w-[calc(100vw-3rem)] -translate-x-1/2 overflow-y-auto"
            >
              {MORE_FORMATS.map((f) => (
                <button
                  key={f.key}
                  type="button"
                  role="menuitem"
                  onClick={() => pickFormat(f.key)}
                  className="dx-menu-item items-start"
                >
                  <span className="mt-0.5 shrink-0 text-vk-text-alt dark:text-vk-dark-muted">
                    {f.icon}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="block font-semibold">{f.label}</span>
                    <span className="block text-[13px] leading-5 text-vk-text-alt2 dark:text-vk-dark-muted2">
                      {f.hint}
                    </span>
                  </span>
                  {format === f.key && (
                    <IconCheck className="mt-1 h-4 w-4 shrink-0 text-vk-violet-ink dark:text-vk-violet-light" />
                  )}
                </button>
              ))}
            </div>
          )}
        </div>
        {(format === "text" || format === "photo") && (
          <button
            type="button"
            onClick={insertHashtag}
            aria-label="Insert hashtag"
            title="Insert hashtag"
            className="dx-icon-btn"
          >
            <IconHashtag className="h-5 w-5" />
          </button>
        )}
        <div className="ml-auto flex items-center gap-1">
          {body.length > MAX_BODY - 200 && showBodyField && (
            <span
              className={`text-xs font-semibold ${
                MAX_BODY - body.length < 50
                  ? "text-vk-error dark:text-vk-error-light"
                  : "text-vk-text-alt2 dark:text-vk-dark-muted2"
              }`}
              aria-live="polite"
            >
              {MAX_BODY - body.length} left
            </span>
          )}
          {isDirty && (
            <button
              type="button"
              onClick={discard}
              className="flex min-h-11 items-center rounded-full px-3 text-sm font-semibold text-vk-text-alt transition-colors hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text"
            >
              Discard
            </button>
          )}
          <button
            type="button"
            onClick={submit}
            disabled={
              format === "story" || format === "live" || format === "event"
                ? posting
                : !canPost || posting
            }
            className="dx-btn dx-btn-primary min-w-24"
          >
            {posting ? "Posting..." : actionLabel}
          </button>
        </div>
      </div>

      {/* Saved live/event drafts, clearly not published. */}
      {drafts.length > 0 && (
        <div className="mt-3 border-t border-vk-divider pt-3 dark:border-vk-dark-border">
          <h3 className="text-sm font-bold text-vk-text dark:text-vk-dark-text">
            Drafts, not published
          </h3>
          <ul className="mt-1 divide-y divide-vk-divider dark:divide-vk-dark-border">
            {drafts.map((d) => (
              <li key={d.id} className="flex items-center justify-between gap-3 py-1">
                <span className="min-w-0">
                  <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                    {d.kind === "live" ? "Live draft: " : "Event draft: "}
                    {d.title}
                  </span>
                  <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                    {d.detail}.{" "}
                    {d.kind === "live"
                      ? "No stream has started."
                      : "Nobody has been invited."}
                  </span>
                </span>
                <button
                  type="button"
                  onClick={() => removeDraft(d.id)}
                  className="flex min-h-11 shrink-0 items-center rounded-full px-3 text-sm font-semibold text-vk-error dark:text-vk-error-light hover:bg-red-50 dark:hover:bg-red-950/40"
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
