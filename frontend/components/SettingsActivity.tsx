"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import {
  archivePost,
  deleteReview,
  getAccountSettings,
  getActivity,
  listRestricted,
  permanentlyDeletePost,
  restorePost,
  saveReview,
  sendSupportFeedback,
  setAccountSettings,
  setContentFeedback,
  setRestricted,
  type ActivityItem,
  type SettingsUser,
} from "../lib/settings-api";
import { fetchWithRealAuth, getRealToken, REAL_API_URL } from "../lib/real-api";
import { WALLPAPERS, WallpaperLayer, useWallpaper } from "../app/messages/ChatBits";
import {
  IconArchive,
  IconAtSign,
  IconChat,
  IconCheck,
  IconChevronRight,
  IconClock,
  IconDelete,
  IconEye,
  IconEyeOff,
  IconFilm,
  IconGrid,
  IconHeart,
  IconHighlights,
  IconIgBookmark,
  IconIgRepost,
  IconInfoCircle,
  IconSticker,
} from "./icons";

const NOTE = "text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted";
const ERR = "text-sm font-medium text-vk-error dark:text-vk-error-light";
const sectionHref = (s: string) => `/settings/?section=${encodeURIComponent(s)}`;

function dateLabel(ts: number) {
  try {
    return new Intl.DateTimeFormat(undefined, {
      day: "numeric", month: "short", year: "numeric",
    }).format(new Date(ts));
  } catch { return ""; }
}

export function YourActivityPanel() {
  const groups: { title?: string; rows: [string, string, React.ReactNode][] }[] = [
    { rows: [
      ["activity-likes", "Likes", <IconHeart key="i" className="h-6 w-6" />],
      ["activity-comments", "Comments", <IconChat key="i" className="h-6 w-6" />],
      ["activity-reposts", "Reposts", <IconIgRepost key="i" className="h-6 w-6" />],
      ["activity-tags", "Tags", <IconAtSign key="i" className="h-6 w-6" />],
      ["activity-sticker-responses", "Sticker responses", <IconSticker key="i" className="h-6 w-6" />],
      ["activity-reviews", "Reviews", <IconInfoCircle key="i" className="h-6 w-6" />],
    ]},
    { title: "Removed and archived content", rows: [
      ["activity-recently-deleted", "Recently deleted", <IconDelete key="i" className="h-6 w-6" />],
      ["activity-archived", "Archived", <IconClock key="i" className="h-6 w-6" />],
    ]},
    { title: "Content you shared", rows: [
      ["activity-posts", "Posts", <IconGrid key="i" className="h-6 w-6" />],
      ["activity-reels", "Reels", <IconFilm key="i" className="h-6 w-6" />],
      ["activity-highlights", "Highlights", <IconHighlights key="i" className="h-6 w-6" />],
    ]},
    { title: "Suggested content", rows: [
      ["activity-not-interested", "Not interested", <IconEyeOff key="i" className="h-6 w-6" />],
      ["activity-interested", "Interested", <IconEye key="i" className="h-6 w-6" />],
    ]},
  ];
  return (
    <div className="-mx-4 -my-4">
      {groups.map((group, gi) => (
        <div key={group.title ?? gi} className={gi ? "border-t-8 border-vk-highlight dark:border-vk-dark-alt" : ""}>
          {group.title && (
            <h3 className="px-4 pb-1 pt-4 text-sm font-semibold text-vk-text-alt dark:text-vk-dark-muted">
              {group.title}
            </h3>
          )}
          {group.rows.map(([id, label, icon]) => (
            <Link key={id} href={sectionHref(id)}
              className="flex min-h-[58px] items-center gap-3 px-4 py-2 text-[16px] font-medium text-vk-text hover:bg-vk-highlight dark:text-vk-dark-text dark:hover:bg-vk-dark-alt">
              <span className="flex h-9 w-9 items-center justify-center">{icon}</span>
              <span className="flex-1">{label}</span>
              <IconChevronRight className="h-5 w-5 text-vk-text-alt2 dark:text-vk-dark-muted2" />
            </Link>
          ))}
        </div>
      ))}
    </div>
  );
}

export function ActivityListPanel({ kind }: { kind: string }) {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const load = useCallback(async () => {
    setError("");
    try { setItems(await getActivity(kind)); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load this list."); setItems([]); }
  }, [kind]);
  useEffect(() => { void load(); }, [load]);

  const act = async (item: ActivityItem, action: string) => {
    setBusy(item.id + action); setError("");
    try {
      if (action === "archive") await archivePost(item.id, true);
      if (action === "unarchive") await archivePost(item.id, false);
      if (action === "restore") await restorePost(item.id);
      if (action === "permanent") {
        if (!window.confirm("Delete permanently? This cannot be undone.")) return;
        await permanentlyDeletePost(item.id);
      }
      if (action === "remove-feedback") await setContentFeedback(item.id, null);
      if (action === "delete-review") await deleteReview(item.id);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "That action failed.");
    } finally { setBusy(""); }
  };

  if (items === null) return <p className={NOTE}>Loading from the server…</p>;
  return (
    <div className="space-y-3">
      {kind === "recently-deleted" && (
        <p className={NOTE}>Deleted posts and reels stay recoverable here for 30 days. Restore brings them back; permanent delete removes the content and its media.</p>
      )}
      {kind === "archived" && (
        <p className={NOTE}>Archived content is hidden from your profile, feed and search until you unarchive it.</p>
      )}
      {(kind === "interested" || kind === "not-interested") && (
        <p className={NOTE}>These signals are saved on the server and used to tune suggested content. Remove one to undo it.</p>
      )}
      {error && <p role="alert" className={ERR}>{error}</p>}
      {items.length === 0 ? (
        <p className="py-8 text-center text-sm text-vk-text-alt dark:text-vk-dark-muted">Nothing here yet.</p>
      ) : (
        <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
          {items.map((item) => {
            const href = item.post || item.post_id
              ? `/posts/?id=${encodeURIComponent(item.post?.id ?? item.post_id ?? "")}`
              : item.conversation_id
                ? `/messages/thread?id=${encodeURIComponent(item.conversation_id)}`
                : item.username ? `/u/?username=${encodeURIComponent(item.username)}` : null;
            const body = (
              <>
                {item.media_url ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={item.media_url} alt="" className="h-14 w-14 shrink-0 rounded-[10px] object-cover" />
                ) : (
                  <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-[10px] bg-vk-highlight text-vk-text-alt dark:bg-vk-dark-alt dark:text-vk-dark-muted">
                    <IconIgBookmark className="h-6 w-6" />
                  </span>
                )}
                <span className="min-w-0 flex-1">
                  <span className="line-clamp-2 text-[15px] font-medium text-vk-text dark:text-vk-dark-text">{item.title}</span>
                  <span className="mt-0.5 block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                    {item.subtitle}{item.subtitle ? " · " : ""}{dateLabel(item.created_at)}
                  </span>
                </span>
              </>
            );
            return (
              <li key={item.id} className="py-3">
                {href ? <Link href={href} className="flex items-center gap-3">{body}</Link>
                  : <div className="flex items-center gap-3">{body}</div>}
                <div className="mt-2 flex flex-wrap gap-2 pl-[68px]">
                  {(kind === "posts" || kind === "reels") && (
                    <button type="button" disabled={!!busy} onClick={() => void act(item, "archive")}
                      className="dx-btn dx-btn-secondary min-h-11 px-4">Archive</button>
                  )}
                  {kind === "archived" && (
                    <button type="button" disabled={!!busy} onClick={() => void act(item, "unarchive")}
                      className="dx-btn dx-btn-secondary min-h-11 px-4">Unarchive</button>
                  )}
                  {kind === "recently-deleted" && (<>
                    <button type="button" disabled={!!busy} onClick={() => void act(item, "restore")}
                      className="dx-btn dx-btn-primary min-h-11 px-4">Restore</button>
                    <button type="button" disabled={!!busy} onClick={() => void act(item, "permanent")}
                      className="dx-btn min-h-11 bg-vk-error px-4 font-semibold text-white">Delete permanently</button>
                  </>)}
                  {(kind === "interested" || kind === "not-interested") && (
                    <button type="button" disabled={!!busy} onClick={() => void act(item, "remove-feedback")}
                      className="dx-btn dx-btn-secondary min-h-11 px-4">Remove signal</button>
                  )}
                  {kind === "reviews" && (
                    <button type="button" disabled={!!busy} onClick={() => void act(item, "delete-review")}
                      className="dx-btn dx-btn-secondary min-h-11 px-4">Delete review</button>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}

export function ManagePostsPanel() {
  const [tab, setTab] = useState<"posts" | "reels">("posts");
  return (
    <div className="space-y-3">
      <div className="flex gap-2" role="group" aria-label="Manage content type">
        {(["posts", "reels"] as const).map((t) => (
          <button key={t} type="button" aria-pressed={tab === t} data-active={tab === t}
            onClick={() => setTab(t)} className="dx-chip min-h-11 px-5 capitalize">{t}</button>
        ))}
      </div>
      <ActivityListPanel key={tab} kind={tab} />
    </div>
  );
}

export function ReviewsPanel() {
  const [username, setUsername] = useState("");
  const [rating, setRating] = useState(5);
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  const [reload, setReload] = useState(0);
  return (
    <div className="space-y-4">
      <form className="space-y-3" onSubmit={async (e) => {
        e.preventDefault(); setError(""); setMsg("");
        try {
          await saveReview(username, rating, body);
          setMsg("Review saved."); setUsername(""); setBody(""); setReload((n) => n + 1);
        } catch (err) { setError(err instanceof Error ? err.message : "Could not save the review."); }
      }}>
        <p className={NOTE}>Review a creator you have interacted with. One review per person; saving again updates it.</p>
        <input value={username} onChange={(e) => setUsername(e.target.value)} required
          placeholder="Username" aria-label="Username to review" className="dx-input" />
        <div className="flex gap-1" role="group" aria-label="Rating">
          {[1,2,3,4,5].map((n) => (
            <button key={n} type="button" aria-label={`${n} stars`} aria-pressed={rating === n}
              onClick={() => setRating(n)}
              className={`min-h-11 min-w-11 text-2xl ${n <= rating ? "text-amber-500" : "text-vk-text-alt2"}`}>★</button>
          ))}
        </div>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={1000}
          placeholder="What was good or bad?" aria-label="Review text" className="dx-input min-h-24" />
        {error && <p role="alert" className={ERR}>{error}</p>}
        {msg && <p role="status" className={NOTE}>{msg}</p>}
        <button type="submit" className="dx-btn dx-btn-primary min-h-11 px-5">Save review</button>
      </form>
      <div className="border-t border-vk-divider pt-2 dark:border-vk-dark-border">
        <ActivityListPanel key={reload} kind="reviews" />
      </div>
    </div>
  );
}

export function RestrictedPanel() {
  const [people, setPeople] = useState<SettingsUser[] | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  const load = useCallback(async () => {
    try { setPeople(await listRestricted()); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not load restricted accounts."); setPeople([]); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  return (
    <div className="space-y-3">
      <p className={NOTE}>Restricted people cannot comment on your content or start a new direct message with you. They are not told.</p>
      <form className="flex gap-2" onSubmit={async (e) => {
        e.preventDefault(); setError("");
        try { await setRestricted(username, true); setUsername(""); await load(); }
        catch (err) { setError(err instanceof Error ? err.message : "Could not restrict that account."); }
      }}>
        <input value={username} onChange={(e) => setUsername(e.target.value)} required
          placeholder="Username" aria-label="Username to restrict" className="dx-input min-w-0 flex-1" />
        <button className="dx-btn dx-btn-primary min-h-11 px-4">Restrict</button>
      </form>
      {error && <p role="alert" className={ERR}>{error}</p>}
      {people === null ? <p className={NOTE}>Loading…</p> : people.length === 0
        ? <p className={NOTE}>Nobody is restricted.</p>
        : <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
            {people.map((p) => (
              <li key={p.username} className="flex min-h-12 items-center gap-3 py-1">
                <span className="min-w-0 flex-1">
                  <span className="block truncate font-semibold text-vk-text dark:text-vk-dark-text">{p.display_name || p.username}</span>
                  <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">@{p.username}</span>
                </span>
                <button type="button" className="dx-btn dx-btn-secondary min-h-11 px-4"
                  onClick={async () => { await setRestricted(p.username, false); await load(); }}>Unrestrict</button>
              </li>
            ))}
          </ul>}
    </div>
  );
}

export function HideStoryPanel() {
  const [list, setList] = useState<string[] | null>(null);
  const [username, setUsername] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    getAccountSettings().then((s) => setList(s.hide_story_from ?? []))
      .catch(() => setList([]));
  }, []);
  const save = async (next: string[]) => {
    setList(next); setError("");
    try { await setAccountSettings({ hide_story_from: next }); }
    catch (e) { setError(e instanceof Error ? e.message : "Could not save."); }
  };
  return (
    <div className="space-y-3">
      <p className={NOTE}>People on this list are excluded from your story audience setting. Saved on the server.</p>
      <form className="flex gap-2" onSubmit={(e) => {
        e.preventDefault();
        const u = username.trim().toLowerCase().replace(/^@/, "");
        if (!u || list?.includes(u)) return;
        setUsername(""); void save([...(list ?? []), u]);
      }}>
        <input value={username} onChange={(e) => setUsername(e.target.value)} required
          placeholder="Username" aria-label="Hide story from username" className="dx-input min-w-0 flex-1" />
        <button className="dx-btn dx-btn-primary min-h-11 px-4">Hide</button>
      </form>
      {error && <p role="alert" className={ERR}>{error}</p>}
      {list === null ? <p className={NOTE}>Loading…</p> : list.length === 0
        ? <p className={NOTE}>Your story is not hidden from anyone.</p>
        : <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
            {list.map((u) => (
              <li key={u} className="flex min-h-12 items-center gap-3">
                <span className="flex-1 font-medium text-vk-text dark:text-vk-dark-text">@{u}</span>
                <button type="button" className="dx-btn dx-btn-secondary min-h-11 px-4"
                  onClick={() => void save(list.filter((x) => x !== u))}>Unhide</button>
              </li>
            ))}
          </ul>}
    </div>
  );
}

export function ShareProfilePanel({ username }: { username: string }) {
  const [copied, setCopied] = useState(false);
  const url = `https://mrtinmlr.github.io/Dixlen/@${encodeURIComponent(username)}`;
  return (
    <div className="space-y-3">
      <p className={NOTE}>Anyone with this link can open your public profile.</p>
      <p className="break-all rounded-[12px] bg-vk-highlight px-4 py-3 font-medium text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">{url}</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" className="dx-btn dx-btn-primary min-h-11 px-5" onClick={async () => {
          try { await navigator.clipboard.writeText(url); setCopied(true); } catch { setCopied(false); }
        }}>{copied ? "Copied" : "Copy link"}</button>
        <button type="button" className="dx-btn dx-btn-secondary min-h-11 px-5" onClick={async () => {
          if (navigator.share) await navigator.share({ title: `@${username} on Dixlen`, url }).catch(() => {});
        }}>Share…</button>
      </div>
    </div>
  );
}

export function CrosspostingPanel({ username }: { username: string }) {
  const url = `https://mrtinmlr.github.io/Dixlen/@${encodeURIComponent(username)}`;
  const text = encodeURIComponent(`Find me on Dixlen: @${username}`);
  const encoded = encodeURIComponent(url);
  const targets = [
    ["Share to X", `https://twitter.com/intent/tweet?text=${text}&url=${encoded}`],
    ["Share to Telegram", `https://t.me/share/url?url=${encoded}&text=${text}`],
    ["Share to WhatsApp", `https://wa.me/?text=${text}%20${encoded}`],
  ];
  return (
    <div className="space-y-3">
      <p className={NOTE}>Dixlen does not hold tokens for other networks, so crossposting opens that app with your Dixlen link ready. Nothing is posted without your tap there.</p>
      {targets.map(([label, href]) => (
        <a key={label} href={href} target="_blank" rel="noreferrer"
          className="flex min-h-12 items-center justify-between font-medium text-vk-text hover:underline dark:text-vk-dark-text">
          {label}<IconChevronRight className="h-5 w-5" />
        </a>
      ))}
    </div>
  );
}

export function SupportPanel({ kind }: { kind: "question" | "feedback" | "problem" }) {
  const [body, setBody] = useState("");
  const [msg, setMsg] = useState("");
  const [error, setError] = useState("");
  return (
    <form className="space-y-3" onSubmit={async (e) => {
      e.preventDefault(); setError(""); setMsg("");
      try {
        await sendSupportFeedback(kind, body);
        setBody(""); setMsg("Sent. It is saved with your account for the Dixlen team to review.");
      } catch (err) { setError(err instanceof Error ? err.message : "Could not send."); }
    }}>
      <p className={NOTE}>
        {kind === "question" ? "Ask about your account or how Dixlen works."
          : kind === "problem" ? "Describe what broke, where, and what you expected."
          : "Tell us what to improve. Specific examples help most."}
      </p>
      <textarea value={body} onChange={(e) => setBody(e.target.value)} required maxLength={4000}
        className="dx-input min-h-32" aria-label="Message" />
      {error && <p role="alert" className={ERR}>{error}</p>}
      {msg && <p role="status" className={NOTE}>{msg}</p>}
      <button className="dx-btn dx-btn-primary min-h-11 px-5">Send</button>
    </form>
  );
}

export function DevicePermissionsPanel() {
  const [states, setStates] = useState<Record<string, string>>({});
  const names = ["camera", "microphone", "geolocation", "notifications"] as const;
  const refresh = useCallback(async () => {
    const next: Record<string, string> = {};
    for (const name of names) {
      try {
        if (name === "notifications" && "Notification" in window) {
          next[name] = Notification.permission;
        } else if (navigator.permissions?.query) {
          next[name] = (await navigator.permissions.query({ name: name as PermissionName })).state;
        } else next[name] = "not reported by this browser";
      } catch { next[name] = "not reported by this browser"; }
    }
    setStates(next);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  const request = async (name: string) => {
    try {
      if (name === "camera") (await navigator.mediaDevices.getUserMedia({ video: true })).getTracks().forEach((t) => t.stop());
      if (name === "microphone") (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach((t) => t.stop());
      if (name === "geolocation") await new Promise((res, rej) => navigator.geolocation.getCurrentPosition(res, rej));
      if (name === "notifications") await Notification.requestPermission();
    } catch { /* state refresh shows the result */ }
    await refresh();
  };
  return (
    <div className="space-y-3">
      <p className={NOTE}>These are this browser&apos;s real permissions for Dixlen. The web cannot grant phone contacts or the full photo library; those are chosen per file in the picker.</p>
      <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
        {names.map((name) => (
          <li key={name} className="flex min-h-14 items-center gap-3 py-2">
            <span className="min-w-0 flex-1">
              <span className="block font-medium capitalize text-vk-text dark:text-vk-dark-text">{name}</span>
              <span className="block text-[13px] capitalize text-vk-text-alt dark:text-vk-dark-muted">{states[name] ?? "Checking…"}</span>
            </span>
            {states[name] === "prompt" || states[name] === "default" ? (
              <button type="button" className="dx-btn dx-btn-secondary min-h-11 px-4"
                onClick={() => void request(name)}>Allow</button>
            ) : states[name] === "granted" ? <IconCheck className="h-5 w-5 text-vk-violet-ink" /> : null}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FreeSpacePanel() {
  const [usage, setUsage] = useState<string>("Checking…");
  const [msg, setMsg] = useState("");
  const refresh = useCallback(async () => {
    try {
      const est = await navigator.storage?.estimate();
      setUsage(est ? `${((est.usage ?? 0) / 1024 / 1024).toFixed(1)} MB used by Dixlen in this browser` : "This browser does not report storage use.");
    } catch { setUsage("This browser does not report storage use."); }
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <div className="space-y-3">
      <p className="text-sm text-vk-text dark:text-vk-dark-text">{usage}</p>
      <p className={NOTE}>Clearing cached files signs nothing out and deletes no posts or messages. Pages may load once more from the network.</p>
      {msg && <p role="status" className={NOTE}>{msg}</p>}
      <button type="button" className="dx-btn dx-btn-primary min-h-11 px-5" onClick={async () => {
        let cleared = 0;
        if ("caches" in window) {
          for (const key of await caches.keys()) if (await caches.delete(key)) cleared++;
        }
        setMsg(cleared ? `Cleared ${cleared} cache${cleared === 1 ? "" : "s"}.` : "No cached files to clear.");
        await refresh();
      }}>Clear cached files</button>
    </div>
  );
}

export function OfflineVideosPanel() {
  const [items, setItems] = useState<ActivityItem[] | null>(null);
  useEffect(() => { getActivity("reels").then(setItems).catch(() => setItems([])); }, []);
  return (
    <div className="space-y-3">
      <p className={NOTE}>Your reels, ready to download to this device for offline viewing. Dixlen does not silently store other people&apos;s videos.</p>
      {items === null ? <p className={NOTE}>Loading…</p> : items.length === 0
        ? <p className={NOTE}>You have no reels to download yet.</p>
        : <ul className="divide-y divide-vk-divider dark:divide-vk-dark-border">
            {items.map((item) => (
              <li key={item.id} className="flex min-h-14 items-center gap-3 py-2">
                <span className="min-w-0 flex-1 truncate font-medium text-vk-text dark:text-vk-dark-text">{item.title}</span>
                {item.post?.media_url && (
                  <a href={item.post.media_url} download className="dx-btn dx-btn-secondary min-h-11 px-4">Download</a>
                )}
              </li>
            ))}
          </ul>}
    </div>
  );
}

export function WallpaperPanel() {
  const { wallpaperIndex, setWallpaper } = useWallpaper();
  return (
    <div className="space-y-3">
      <p className={NOTE}>Default chat wallpaper on this device. A shared wallpaper set inside a chat still wins for that chat.</p>
      <div className="grid grid-cols-2 gap-3">
        {WALLPAPERS.map((wp, i) => (
          <button key={wp.name} type="button" aria-pressed={wallpaperIndex === i}
            onClick={() => setWallpaper(i)}
            className={`relative h-28 overflow-hidden rounded-[14px] text-left ring-2 ${wallpaperIndex === i ? "ring-vk-violet" : "ring-transparent"}`}>
            <WallpaperLayer index={i} />
            <span className="absolute bottom-2 left-3 text-sm font-semibold text-vk-text dark:text-vk-dark-text">{wp.name}</span>
            {wallpaperIndex === i && <IconCheck className="absolute right-2 top-2 h-5 w-5 text-vk-violet-ink" />}
          </button>
        ))}
      </div>
    </div>
  );
}

export function ProfileToolsPanel() {
  const [professional, setProfessional] = useState<boolean | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    const token = getRealToken();
    if (!token) { setProfessional(false); return; }
    fetchWithRealAuth(`${REAL_API_URL}/me`, { headers: { Authorization: `Bearer ${token}` } })
      .then((r) => r.json()).then((d) => setProfessional(Boolean(d.user?.is_professional)))
      .catch(() => setProfessional(false));
  }, []);
  const toggle = async (next: boolean) => {
    setProfessional(next); setError("");
    const token = getRealToken();
    try {
      const res = await fetchWithRealAuth(`${REAL_API_URL}/me`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ is_professional: next }),
      });
      if (!res.ok) throw new Error("Could not save.");
    } catch (e) {
      setProfessional(!next);
      setError(e instanceof Error ? e.message : "Could not save.");
    }
  };
  return (
    <div className="space-y-3">
      <label className="flex min-h-14 cursor-pointer items-center justify-between gap-4">
        <span>
          <span className="block font-semibold text-vk-text dark:text-vk-dark-text">Professional account</span>
          <span className={NOTE}>Shows a professional label and unlocks creator tools such as Insights.</span>
        </span>
        <input type="checkbox" role="switch" className="dx-switch" disabled={professional === null}
          checked={Boolean(professional)} onChange={(e) => void toggle(e.target.checked)}
          aria-label="Professional account" />
      </label>
      {error && <p role="alert" className={ERR}>{error}</p>}
      <div className="flex flex-wrap gap-x-5">
        <Link href={sectionHref("insights")} className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline">Insights</Link>
        <Link href={sectionHref("manage-posts")} className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline">Manage posts</Link>
        <Link href={sectionHref("scheduled")} className="inline-flex min-h-11 items-center font-semibold text-vk-violet-ink hover:underline">Scheduled</Link>
      </div>
    </div>
  );
}

export function ArchivePanel() {
  return (
    <div className="space-y-4">
      <ActivityListPanel kind="archived" />
      <p className={NOTE}>
        <IconArchive className="mr-1 inline h-4 w-4" />
        Archived chats stay in Messages under Archived.
      </p>
    </div>
  );
}
