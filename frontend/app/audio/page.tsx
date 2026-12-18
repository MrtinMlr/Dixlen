"use client";

// Sound page, Instagram/YouTube-Shorts grammar in Dixlen dress:
// back + search-related + share on top, cover with a play/pause
// preview (hidden <audio>, progress + seek), title, owner, use
// count, Preview/Save, a sticky Use sound / Post to Story bar,
// then the 3-column grid of reels using the sound with the
// Original badge on the source reel. Optional server fields
// (duration, cover, trending, saved) render only when provided;
// duration also fills in from the preview's own metadata.
import Link from "next/link";
import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import * as postsApi from "../../lib/posts-api";
import { getReelAudio, type RealPost, type ReelAudio } from "../../lib/posts-api";
import { fmtK } from "../../lib/api";
import { profileHref } from "../../lib/profile-link";
import { Avatar } from "../../components/Avatar";
import { SafeImage } from "../../components/SafeMedia";
import {
  IconChevronLeft,
  IconFlame,
  IconIgBookmark,
  IconIgEye,
  IconIgPlay,
  IconIgSearch,
  IconMusic,
  IconPause,
  IconPlay,
  IconShareNodes,
  IconStoryPlus,
} from "../../components/icons";

/** getReelAudio's audio plus the optional fields newer backends may
 *  send. Everything optional is shown only when actually provided. */
type AudioDetail = ReelAudio & {
  owner_display_name: string;
  owner_avatar_url: string | null;
  source_post_id: string;
  cover_url?: string | null;
  poster_url?: string | null;
  thumbnail_url?: string | null;
  duration?: number | null;
  duration_seconds?: number | null;
  duration_ms?: number | null;
  is_trending?: boolean;
  trending?: boolean;
  trending_rank?: number | null;
  saved_by_me?: boolean;
  saved?: boolean;
};

const SAVED_KEY = "dixlen:saved-audios";

function localSavedIds(): string[] {
  try {
    const raw = window.localStorage.getItem(SAVED_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function setLocalSaved(id: string, saved: boolean) {
  try {
    const ids = new Set(localSavedIds());
    if (saved) ids.add(id);
    else ids.delete(id);
    window.localStorage.setItem(SAVED_KEY, JSON.stringify([...ids]));
  } catch {}
}

/** Provided duration in seconds, whichever spelling the server used. */
function providedDuration(audio: AudioDetail): number | null {
  if (audio.duration_seconds && audio.duration_seconds > 0) return audio.duration_seconds;
  if (audio.duration_ms && audio.duration_ms > 0) return audio.duration_ms / 1000;
  if (audio.duration && audio.duration > 0) {
    // Bare `duration`: seconds for a sound; a huge value is ms.
    return audio.duration > 3600 ? audio.duration / 1000 : audio.duration;
  }
  return null;
}

function fmtTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return "0:00";
  const total = Math.round(seconds);
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
}

const iconBtn =
  "dx-icon-btn shrink-0 text-vk-text hover:bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:text-vk-dark-text dark:hover:bg-vk-dark-alt";

function TopBar({
  title,
  searchHref,
  onShare,
  shareDisabled,
}: {
  title: string;
  searchHref: string | null;
  onShare?: () => void;
  shareDisabled?: boolean;
}) {
  const router = useRouter();
  return (
    <header className="sticky top-[calc(3.5rem+env(safe-area-inset-top))] z-30 -mx-4 border-b border-vk-divider bg-vk-bg/85 px-2 backdrop-blur-md dark:border-vk-dark-border dark:bg-vk-dark-bg/85 sm:-mx-6 sm:px-4 lg:top-14">
      <div className="flex h-12 items-center">
        <button
          type="button"
          aria-label="Back"
          onClick={() => {
            if (window.history.length > 1) router.back();
            else router.push("/reels");
          }}
          className={iconBtn}
        >
          <IconChevronLeft className="h-6 w-6" />
        </button>
        <h1 className="min-w-0 flex-1 truncate px-1 text-center text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
          {title}
        </h1>
        {searchHref ? (
          <Link href={searchHref} aria-label="Search related sounds" title="Search related sounds" className={iconBtn}>
            <IconIgSearch className="h-6 w-6" />
          </Link>
        ) : (
          <span className="h-11 w-11 shrink-0" aria-hidden="true" />
        )}
        <button
          type="button"
          aria-label="Share this sound"
          title="Share this sound"
          onClick={onShare}
          disabled={shareDisabled || !onShare}
          className={`${iconBtn} disabled:opacity-40`}
        >
          <IconShareNodes className="h-6 w-6" />
        </button>
      </div>
    </header>
  );
}

function Skeleton() {
  return (
    <div aria-busy="true" aria-label="Loading sound">
      <TopBar title="Audio" searchHref={null} shareDisabled />
      <div className="flex gap-4 pt-5">
        <div className="h-28 w-28 shrink-0 animate-pulse rounded-2xl bg-vk-highlight dark:bg-vk-dark-alt sm:h-36 sm:w-36" />
        <div className="min-w-0 flex-1 pt-1">
          <div className="h-5 w-3/4 animate-pulse rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          <div className="mt-3 h-4 w-1/2 animate-pulse rounded bg-vk-highlight dark:bg-vk-dark-alt" />
          <div className="mt-3 h-4 w-2/5 animate-pulse rounded bg-vk-highlight dark:bg-vk-dark-alt" />
        </div>
      </div>
      <div className="mt-5 flex gap-2">
        <div className="h-11 flex-1 animate-pulse rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
        <div className="h-11 flex-1 animate-pulse rounded-full bg-vk-highlight dark:bg-vk-dark-alt" />
      </div>
      <div className="mt-7 grid grid-cols-3 gap-0.5">
        {Array.from({ length: 9 }).map((_, i) => (
          <div key={i} className="aspect-[3/4] animate-pulse rounded-[4px] bg-vk-highlight dark:bg-vk-dark-alt" />
        ))}
      </div>
    </div>
  );
}

function AudioInner() {
  const id = useSearchParams().get("id") ?? "";
  const [audio, setAudio] = useState<AudioDetail | null>(null);
  const [reels, setReels] = useState<RealPost[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [current, setCurrent] = useState(0);
  const [metaDuration, setMetaDuration] = useState<number | null>(null);
  const [previewError, setPreviewError] = useState(false);

  const [saved, setSaved] = useState(false);
  const [saveBusy, setSaveBusy] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!id) {
      setLoading(false);
      setError("This audio link is missing its sound. Open a sound from a reel instead.");
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError("");
    getReelAudio(id)
      .then((r) => {
        if (cancelled) return;
        const detail = r.audio as AudioDetail;
        setAudio(detail);
        setReels(r.reels ?? []);
        setSaved(detail.saved_by_me ?? detail.saved ?? localSavedIds().includes(detail.id));
        setPlaying(false);
        setCurrent(0);
        setMetaDuration(null);
        setPreviewError(false);
      })
      .catch(() => {
        if (!cancelled) setError("This audio is not available. It may have been removed, or the link is wrong.");
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [id, reloadKey]);

  useEffect(() => {
    if (!notice) return;
    const t = window.setTimeout(() => setNotice(""), 2600);
    return () => window.clearTimeout(t);
  }, [notice]);

  // Stop the preview when leaving the page.
  useEffect(() => () => audioRef.current?.pause(), []);

  if (loading) return <Skeleton />;

  if (error || !audio) {
    return (
      <div>
        <TopBar title="Audio" searchHref={null} shareDisabled />
        <div className="mx-auto max-w-sm px-4 py-16 text-center">
          <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-full bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-violet-light">
            <IconMusic className="h-8 w-8" />
          </div>
          <h2 className="mt-5 text-lg font-bold text-vk-text dark:text-vk-dark-text">Sound unavailable</h2>
          <p className="mt-2 text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
            {error || "This audio is not available."}
          </p>
          <div className="mt-6 flex justify-center gap-2">
            {id && (
              <button type="button" onClick={() => setReloadKey((k) => k + 1)} className="dx-btn dx-btn-primary min-h-11 px-6">
                Try again
              </button>
            )}
            <Link href="/reels" className="dx-btn dx-btn-secondary min-h-11 px-6">
              Back to Reels
            </Link>
          </div>
        </div>
      </div>
    );
  }

  const duration = metaDuration ?? providedDuration(audio);
  const progress = duration && duration > 0 ? Math.min(1, current / duration) : 0;
  const useCount = audio.use_count ?? reels.length;
  const isTrending = Boolean(audio.is_trending ?? audio.trending ?? audio.trending_rank);
  // Source reel first (Instagram pins the original), rest as served.
  const source = reels.find((r) => r.id === audio.source_post_id);
  const orderedReels = source ? [source, ...reels.filter((r) => r.id !== source.id)] : reels;
  const cover =
    audio.cover_url ?? audio.poster_url ?? audio.thumbnail_url ?? source?.poster_url ?? orderedReels[0]?.poster_url ?? null;
  const relatedQuery = audio.title.trim().toLowerCase() === "original audio" ? audio.owner_username : audio.title;
  const searchHref = `/search?q=${encodeURIComponent(relatedQuery)}`;

  const togglePreview = async () => {
    const el = audioRef.current;
    if (!el || !audio.media_url) return;
    if (playing) {
      el.pause();
      return;
    }
    setPreviewError(false);
    try {
      await el.play();
    } catch {
      setPlaying(false);
      setPreviewError(true);
    }
  };

  const seek = (event: React.MouseEvent<HTMLDivElement>) => {
    const el = audioRef.current;
    if (!el || !duration) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    el.currentTime = ratio * duration;
    setCurrent(el.currentTime);
  };

  const share = async () => {
    const url = window.location.href;
    try {
      if (navigator.share) {
        await navigator.share({ title: `${audio.title} on Dixlen`, url });
        return;
      }
      await navigator.clipboard.writeText(url);
      setNotice("Link copied");
    } catch {
      // Share sheet dismissed, or clipboard blocked: stay quiet
      // unless copying was the only route and it failed too.
      if (!navigator.share) setNotice("Couldn't copy the link");
    }
  };

  const toggleSave = async () => {
    if (saveBusy) return;
    const next = !saved;
    setSaved(next);
    setSaveBusy(true);
    try {
      // posts-api may export saveReelAudio(id) -> { saved }; until
      // it does, the toggle persists on this device instead.
      const saveReelAudio = (
        postsApi as { saveReelAudio?: (audioId: string) => Promise<{ saved: boolean }> }
      ).saveReelAudio;
      if (typeof saveReelAudio === "function") {
        const result = await saveReelAudio(audio.id);
        setSaved(result.saved);
        setLocalSaved(audio.id, result.saved);
        setNotice(result.saved ? "Saved to your sounds" : "Removed from your sounds");
      } else {
        setLocalSaved(audio.id, next);
        setNotice(next ? "Saved on this device" : "Removed from saved sounds");
      }
    } catch {
      setSaved(!next);
      setNotice("Couldn't save this sound. Try again.");
    } finally {
      setSaveBusy(false);
    }
  };

  const useSound = (kind: "reel" | "story") => {
    audioRef.current?.pause();
    try {
      window.sessionStorage.setItem(
        "dixlen:use-audio",
        JSON.stringify({ id: audio.id, title: audio.title, owner: audio.owner_username }),
      );
    } catch {}
    window.dispatchEvent(new CustomEvent("dixlen:create", { detail: { kind } }));
  };

  return (
    <div>
      <TopBar title={audio.title} searchHref={searchHref} onShare={share} />

      {/* Hero: cover + title/owner/meta, YouTube/Instagram style. */}
      <section className="flex gap-4 pt-5">
        <button
          type="button"
          onClick={togglePreview}
          disabled={!audio.media_url}
          aria-label={playing ? `Pause preview of ${audio.title}` : `Play preview of ${audio.title}`}
          className="group relative h-28 w-28 shrink-0 overflow-hidden rounded-2xl bg-vk-violet text-white shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet focus-visible:ring-offset-2 disabled:cursor-default dark:focus-visible:ring-offset-vk-dark-bg sm:h-36 sm:w-36"
        >
          {cover ? (
            // tiny: no sensitive gate / retry button nested in this button
            <SafeImage src={cover} alt="" tiny loading="eager" className="absolute inset-0 h-full w-full object-cover" />
          ) : (
            <>
              <span aria-hidden="true" className="absolute -right-6 -top-6 h-24 w-24 rounded-full border-[10px] border-white/15" />
              <span aria-hidden="true" className="absolute -bottom-8 -left-4 h-24 w-24 rounded-full border-[10px] border-white/10" />
              <IconMusic className="absolute inset-0 m-auto h-12 w-12" />
            </>
          )}
          {audio.media_url && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/25 transition-colors group-hover:bg-black/35">
              <span className="flex h-12 w-12 items-center justify-center rounded-full bg-black/55 backdrop-blur-sm">
                {playing ? <IconPause className="h-6 w-6" /> : <IconPlay className="ml-0.5 h-6 w-6" />}
              </span>
            </span>
          )}
          {playing && (
            <span aria-hidden="true" className="absolute bottom-2 left-2 flex items-end gap-[3px]">
              {[10, 16, 7].map((h, i) => (
                <span
                  key={i}
                  className="w-[3px] animate-pulse rounded-full bg-white"
                  style={{ height: h, animationDelay: `${i * 160}ms` }}
                />
              ))}
            </span>
          )}
        </button>

        <div className="min-w-0 flex-1">
          <h2 className="line-clamp-2 text-xl font-bold leading-snug text-vk-text dark:text-vk-dark-text sm:text-2xl">
            {audio.title}
          </h2>
          <Link
            href={profileHref(audio.owner_username)}
            className="mt-2.5 flex min-w-0 items-center gap-2.5 rounded-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet"
          >
            <Avatar
              username={audio.owner_username}
              displayName={audio.owner_display_name}
              avatarUrl={audio.owner_avatar_url}
              size="sm"
              pixelSize={40}
              ring={false}
            />
            <span className="min-w-0">
              <span className="block truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                {audio.owner_display_name || audio.owner_username}
              </span>
              <span className="block truncate text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
                @{audio.owner_username}
              </span>
            </span>
          </Link>
          <p className="mt-2.5 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
            <span title={`${useCount.toLocaleString()} reels`}>
              {fmtK(useCount)} {useCount === 1 ? "reel" : "reels"}
            </span>
            {duration != null && (
              <>
                <span aria-hidden="true">·</span>
                <span>{fmtTime(duration)}</span>
              </>
            )}
            {audio.mode === "original" && (
              <>
                <span aria-hidden="true">·</span>
                <span>Original audio</span>
              </>
            )}
          </p>
          {isTrending && (
            <span className="mt-2 inline-flex items-center gap-1 rounded-full bg-vk-violet-soft px-2.5 py-1 text-xs font-semibold text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-violet-light">
              <IconFlame className="h-3.5 w-3.5" />
              Trending{audio.trending_rank ? ` #${audio.trending_rank}` : ""}
            </span>
          )}
        </div>
      </section>

      {/* Hidden preview player + progress/seek. */}
      {audio.media_url ? (
        <>
          <audio
            ref={audioRef}
            src={audio.media_url}
            preload="metadata"
            className="hidden"
            onPlay={() => setPlaying(true)}
            onPause={() => setPlaying(false)}
            onEnded={() => {
              setPlaying(false);
              setCurrent(0);
            }}
            onTimeUpdate={(e) => setCurrent(e.currentTarget.currentTime)}
            onLoadedMetadata={(e) => {
              if (Number.isFinite(e.currentTarget.duration)) setMetaDuration(e.currentTarget.duration);
            }}
            onError={() => {
              setPlaying(false);
              setPreviewError(true);
            }}
          />
          <div className="mt-4 flex items-center gap-3">
            <div
              role="progressbar"
              aria-label="Preview progress"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.round(progress * 100)}
              onClick={seek}
              className="h-6 flex-1 cursor-pointer"
            >
              <div className="mt-[11px] h-1 overflow-hidden rounded-full bg-vk-progress-track dark:bg-vk-dark-alt">
                <div
                  className="h-full rounded-full bg-vk-violet transition-[width] duration-150"
                  style={{ width: `${progress * 100}%` }}
                />
              </div>
            </div>
            <span className="shrink-0 text-xs tabular-nums text-vk-text-alt2 dark:text-vk-dark-muted2">
              {fmtTime(current)}
              {duration != null ? ` / ${fmtTime(duration)}` : ""}
            </span>
          </div>
          {previewError && (
            <p role="alert" className="mt-1 text-[13px] text-vk-error dark:text-vk-error-light">
              Preview couldn&apos;t play. You can still use this sound.
            </p>
          )}
        </>
      ) : (
        <p className="mt-4 text-[13px] text-vk-text-alt2 dark:text-vk-dark-muted2">
          Preview isn&apos;t available for this sound.
        </p>
      )}

      {/* Preview + Save, YouTube Shorts sound-page style. */}
      <div className="mt-3 flex gap-2">
        <button
          type="button"
          onClick={togglePreview}
          disabled={!audio.media_url}
          aria-pressed={playing}
          className="dx-btn dx-btn-secondary min-h-11 flex-1"
        >
          {playing ? <IconPause className="h-5 w-5" /> : <IconPlay className="h-5 w-5" />}
          {playing ? "Pause" : "Preview"}
        </button>
        <button
          type="button"
          onClick={toggleSave}
          disabled={saveBusy}
          aria-pressed={saved}
          className={`dx-btn min-h-11 flex-1 ${
            saved
              ? "bg-vk-violet-soft text-vk-violet-ink hover:bg-vk-violet-soft dark:bg-vk-dark-alt dark:text-vk-violet-light"
              : "dx-btn-secondary"
          }`}
        >
          <IconIgBookmark filled={saved} className="h-5 w-5" />
          {saved ? "Saved" : "Save"}
        </button>
      </div>

      {notice && (
        <p role="status" className="mt-3 text-center text-[13px] font-medium text-vk-text-alt dark:text-vk-dark-muted">
          {notice}
        </p>
      )}

      {/* Reels using this sound. */}
      <section className="mt-7" aria-label="Reels using this sound">
        <h3 className="flex items-baseline gap-2 text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
          Reels using this sound
          <span className="text-[13px] font-medium text-vk-text-alt2 dark:text-vk-dark-muted2">{fmtK(useCount)}</span>
        </h3>
        {orderedReels.length === 0 ? (
          <p className="py-10 text-center text-sm text-vk-text-alt2 dark:text-vk-dark-muted2">
            No reels use this sound yet. Be the first.
          </p>
        ) : (
          <div className="mt-3 grid grid-cols-3 gap-0.5">
            {orderedReels.map((reel, index) => {
              const isOriginal = source ? reel.id === source.id : index === 0;
              return (
                <Link
                  key={reel.id}
                  href={`/reels/?id=${encodeURIComponent(reel.id)}`}
                  aria-label={`Reel by @${reel.author.username}${isOriginal ? ", original" : ""}, ${fmtK(reel.view_count ?? 0)} views`}
                  className="group relative aspect-[3/4] overflow-hidden rounded-[4px] bg-vk-highlight focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet dark:bg-vk-dark-alt"
                >
                  {reel.poster_url ? (
                    <SafeImage
                      src={reel.poster_url}
                      alt=""
                      compact
                      className="absolute inset-0 h-full w-full object-cover transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                  ) : (
                    <span className="absolute inset-0 flex items-center justify-center bg-vk-violet-soft text-vk-violet-ink dark:bg-vk-dark-alt dark:text-vk-violet-light">
                      <IconIgPlay className="h-8 w-8" />
                    </span>
                  )}
                  {isOriginal && (
                    <span className="absolute left-1.5 top-1.5 rounded-md bg-vk-violet px-1.5 py-0.5 text-[11px] font-bold text-white shadow-sm">
                      Original
                    </span>
                  )}
                  <span className="pointer-events-none absolute inset-x-0 bottom-0 bg-gradient-to-t from-black/55 to-transparent px-2 pb-1.5 pt-6 text-[13px] font-semibold text-white">
                    <span className="flex items-center gap-1 drop-shadow-[0_1px_2px_rgba(0,0,0,0.6)]">
                      <IconIgEye className="h-4 w-4" />
                      {fmtK(reel.view_count ?? 0)}
                    </span>
                  </span>
                </Link>
              );
            })}
          </div>
        )}
      </section>

      {/* Sticky actions, clear of the mobile bottom nav. */}
      <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-30 mt-6 lg:bottom-6">
        <div className="flex gap-2 rounded-[20px] border border-vk-border bg-vk-card/90 p-2 shadow-vk-over backdrop-blur-md dark:border-vk-dark-border dark:bg-vk-dark-card/90 dark:shadow-vk-over-dark">
          <button type="button" onClick={() => useSound("reel")} className="dx-btn dx-btn-primary min-h-11 flex-[1.15]">
            <IconMusic className="h-5 w-5" />
            Use sound
          </button>
          <button type="button" onClick={() => useSound("story")} className="dx-btn dx-btn-secondary min-h-11 flex-1">
            <IconStoryPlus className="h-5 w-5" />
            Post to Story
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AudioPage() {
  return (
    <main className="mx-auto w-full max-w-2xl pb-2">
      <Suspense fallback={<Skeleton />}>
        <AudioInner />
      </Suspense>
    </main>
  );
}
