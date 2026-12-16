"use client";
// Sticker bot UI: banner picker + Save / Add-to-pack actions under a
// finished sticker. Pack create/add/share talk to the real backend.
import { useEffect, useRef, useState } from "react";
import { BotAvatar } from "../lib/bot-avatar";
import { STICKER_BOT_USERNAME } from "../lib/sticker-bot";
import {
  addStickerToPack, createStickerPack, listStickerPacks, saveSticker,
  type StickerPack,
} from "../lib/real-api";

export function StickerBotBanner({ busy, onPickPhoto }: { busy: boolean; onPickPhoto: (f: File) => void }) {
  const inputRef = useRef<HTMLInputElement>(null);
  return (
    <div className="rounded-2xl bg-vk-violet-soft px-4 py-3 shadow-lg dark:bg-vk-dark-alt">
      <div className="flex items-start gap-3">
        <BotAvatar username={STICKER_BOT_USERNAME} size={40} />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-vk-text dark:text-vk-dark-text">Send Sticker a photo, get a sticker back</p>
          <p className="mt-0.5 text-[13px] leading-5 text-vk-text-alt dark:text-vk-dark-muted">
            Converted on your device to 512px WebP/PNG with a white outline; transparency in your
            photo is kept. Save it, build packs and share pack links like Telegram.
          </p>
          <button type="button" disabled={busy} onClick={() => inputRef.current?.click()}
            className="dx-press mt-2.5 inline-flex min-h-11 items-center rounded-full bg-vk-violet px-4 text-sm font-semibold text-white disabled:opacity-50">
            {busy ? "Making your sticker…" : "Send a photo"}
          </button>
          <input ref={inputRef} type="file" accept="image/*" className="sr-only"
            aria-label="Choose a photo for Sticker to convert"
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) onPickPhoto(f); }} />
        </div>
      </div>
    </div>
  );
}

export function StickerResultActions({ mediaKey, onNotice }: { mediaKey: string; onNotice: (s: string) => void }) {
  const [open, setOpen] = useState(false);
  const [packs, setPacks] = useState<StickerPack[] | null>(null);
  const [title, setTitle] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!open || packs !== null) return;
    listStickerPacks().then((p) => setPacks(p.filter((x) => x.mine))).catch(() => setPacks([]));
  }, [open, packs]);
  const packLink = (slug: string) => `${window.location.origin}${window.location.pathname.replace(/messages.*$/, "")}messages/?pack=${slug}`;
  const addTo = async (pack: StickerPack) => {
    setBusy(true);
    try {
      const updated = await addStickerToPack(pack.id, mediaKey);
      await navigator.clipboard?.writeText(packLink(updated.slug)).catch(() => {});
      onNotice(`Added to “${updated.title}” — pack link copied, share it with anyone.`);
      setOpen(false);
    } catch { onNotice("Could not add to that pack."); } finally { setBusy(false); }
  };
  const create = async () => {
    if (!title.trim()) return;
    setBusy(true);
    try {
      const pack = await createStickerPack(title.trim());
      setPacks((p) => [pack, ...(p ?? [])]); setTitle("");
      await addTo(pack);
    } catch { onNotice("Could not create that pack."); setBusy(false); }
  };
  const btn = "dx-press min-h-11 rounded-full bg-white px-3.5 text-[13px] font-semibold text-vk-text shadow-sm ring-1 ring-black/5 dark:bg-vk-dark-alt dark:text-vk-dark-text disabled:opacity-50";
  return (
    <div className="mt-1.5">
      <div className="flex flex-wrap gap-1.5">
        <button type="button" className={btn} disabled={busy}
          onClick={() => { setBusy(true); saveSticker(mediaKey).then(() => onNotice("Sticker saved — it is in your sticker picker.")).catch(() => onNotice("Could not save that sticker.")).finally(() => setBusy(false)); }}>
          Save sticker
        </button>
        <button type="button" className={btn} disabled={busy} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
          Add to pack
        </button>
      </div>
      {open && (
        <div className="mt-1.5 w-64 max-w-full rounded-2xl bg-white p-2 shadow-lg ring-1 ring-black/5 dark:bg-vk-dark-card">
          {packs === null ? <p className="px-2 py-2 text-sm text-vk-text-alt">Loading packs…</p> :
            packs.length === 0 ? <p className="px-2 py-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">No packs yet — create your first:</p> :
            packs.map((p) => (
              <button key={p.id} type="button" disabled={busy} onClick={() => void addTo(p)}
                className="flex min-h-11 w-full items-center justify-between rounded-xl px-2.5 text-left text-sm font-medium hover:bg-vk-highlight dark:hover:bg-vk-dark-alt">
                <span className="truncate">{p.title}</span><span className="text-xs text-vk-text-alt">{p.stickers.length}</span>
              </button>
            ))}
          <div className="mt-1 flex gap-1.5">
            <input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="New pack name"
              aria-label="New pack name" maxLength={64}
              className="min-h-11 min-w-0 flex-1 rounded-full bg-vk-highlight px-3 text-sm outline-none dark:bg-vk-dark-alt" />
            <button type="button" disabled={busy || !title.trim()} onClick={() => void create()}
              className="dx-press min-h-11 shrink-0 rounded-full bg-vk-violet px-3.5 text-sm font-semibold text-white disabled:opacity-50">Create</button>
          </div>
        </div>
      )}
    </div>
  );
}
