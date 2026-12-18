"use client";
import Link from "next/link";
import { Suspense, useEffect, useState } from "react";
import { useSearchParams } from "next/navigation";
import { getReelAudio, type RealPost, type ReelAudio } from "../../lib/posts-api";

function AudioInner() {
  const id = useSearchParams().get("id") ?? "";
  const [audio, setAudio] = useState<(ReelAudio & { owner_display_name: string }) | null>(null);
  const [reels, setReels] = useState<RealPost[]>([]);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!id) return;
    getReelAudio(id).then((r) => { setAudio(r.audio); setReels(r.reels); })
      .catch(() => setError("This audio is not available."));
  }, [id]);
  const useAudio = () => {
    if (!audio) return;
    try { window.sessionStorage.setItem("dixlen:use-audio",
      JSON.stringify({ id: audio.id, title: audio.title, owner: audio.owner_username })); } catch {}
    window.dispatchEvent(new CustomEvent("dixlen:create", { detail: { kind: "reel" } }));
  };
  return (
    <main className="mx-auto min-h-dvh max-w-xl px-4 pb-24 pt-6">
      <Link href="/reels" className="text-sm font-semibold">← Reels</Link>
      {error && <p className="mt-8 text-center">{error}</p>}
      {audio && (<>
        <div className="mt-6 text-center">
          <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-vk-violet text-3xl text-white">♪</div>
          <h1 className="mt-4 text-xl font-bold">{audio.title}</h1>
          <p className="mt-1 text-sm opacity-70">@{audio.owner_username} · {audio.use_count} {audio.use_count === 1 ? "reel" : "reels"}</p>
          {audio.media_url && <audio controls src={audio.media_url} className="mx-auto mt-4 w-full max-w-sm" preload="metadata" />}
          <button onClick={useAudio} className="dx-btn dx-btn-primary mt-5 min-h-11 px-8">Use audio</button>
        </div>
        <div className="mt-8 grid grid-cols-3 gap-1">
          {reels.map((r) => (
            <Link key={r.id} href={`/reels/?id=${r.id}`} className="relative aspect-[3/4] overflow-hidden rounded-lg bg-black/10">
              {r.poster_url ? <img src={r.poster_url} alt="" className="h-full w-full object-cover" loading="lazy" />
                : <span className="flex h-full items-center justify-center text-2xl">▶</span>}
              <span className="absolute bottom-1 left-1.5 text-[11px] font-semibold text-white drop-shadow">@{r.author.username}</span>
            </Link>))}
        </div>
      </>)}
    </main>
  );
}
export default function AudioPage() {
  return <Suspense fallback={null}><AudioInner /></Suspense>;
}
