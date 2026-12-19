"use client";

// In-app media library, picker and image editor (Martin, 2026-12-19).
//
// A web app cannot read the phone gallery by itself: the browser
// only hands over files the user explicitly picks. So the first
// pick still goes through the device picker/camera, and every
// picked photo/video is then kept in this device's Dixlen media
// library (IndexedDB, this browser only, never uploaded until the
// user actually posts/sends it). From then on the picker is the
// familiar Recents grid from the screenshots: camera tile, add
// tile, selectable thumbnails with order badges, videos included.
//
// The editor is a real crop tool: drag to pan, pinch/wheel to
// zoom, aspect ratios, rotate, filters and brightness/contrast/
// saturation, rendered to a new file on-device with canvas.

import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from "react";
import {
  IconCamera,
  IconCheck,
  IconChevronDown,
  IconDelete,
  IconEdit,
  IconGallery,
  IconPlay,
  IconX,
} from "./icons";

export interface PickedMedia {
  id: string;
  file: File;
  url: string;
}

export interface MediaAspect {
  label: string;
  /** width / height; null = original */
  value: number | null;
}

export const POST_ASPECTS: MediaAspect[] = [
  { label: "Original", value: null },
  { label: "1:1", value: 1 },
  { label: "4:5", value: 4 / 5 },
  { label: "16:9", value: 16 / 9 },
];

const MAX_LIBRARY_ITEMS = 120;
const MAX_LIBRARY_BYTES = 30 * 1024 * 1024;

interface StoredMedia {
  id: string;
  name: string;
  type: string;
  size: number;
  lastModified: number;
  addedAt: number;
  blob: Blob;
}

function mimeFromName(name: string): string {
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const map: Record<string, string> = {
    jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png",
    gif: "image/gif", webp: "image/webp", heic: "image/heic",
    heif: "image/heif", avif: "image/avif", mp4: "video/mp4",
    webm: "video/webm", mov: "video/quicktime", m4v: "video/x-m4v",
  };
  return map[ext] ?? "";
}

export function mediaTypeOf(file: File): string {
  return file.type || mimeFromName(file.name);
}

function accepted(file: File, accept: string): boolean {
  const type = mediaTypeOf(file);
  if (!type) return false;
  return accept.split(",").some((part) => {
    const rule = part.trim().toLowerCase();
    if (!rule) return false;
    if (rule.endsWith("/*")) return type.startsWith(rule.slice(0, -1));
    if (rule.startsWith(".")) return file.name.toLowerCase().endsWith(rule);
    return type === rule;
  });
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open("dixlen-media-library", 1);
    req.onupgradeneeded = () => {
      if (!req.result.objectStoreNames.contains("media")) {
        req.result.createObjectStore("media", { keyPath: "id" });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function libraryRequest<T>(
  mode: IDBTransactionMode,
  run: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  const db = await openLibraryDb();
  try {
    return await new Promise<T>((resolve, reject) => {
      const tx = db.transaction("media", mode);
      const req = run(tx.objectStore("media"));
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally {
    db.close();
  }
}

async function loadLibrary(): Promise<StoredMedia[]> {
  if (typeof indexedDB === "undefined") return [];
  const rows = await libraryRequest<StoredMedia[]>("readonly", (s) => s.getAll());
  return rows.sort((a, b) => b.addedAt - a.addedAt);
}

async function saveToLibrary(files: File[]): Promise<StoredMedia[]> {
  const now = Date.now();
  const stored: StoredMedia[] = files.map((file, i) => ({
    id: `${file.name}:${file.size}:${file.lastModified}`,
    name: file.name,
    type: mediaTypeOf(file),
    size: file.size,
    lastModified: file.lastModified,
    addedAt: now + i,
    blob: file,
  }));
  if (typeof indexedDB === "undefined") return stored;
  for (const item of stored) {
    if (item.size <= MAX_LIBRARY_BYTES) {
      await libraryRequest("readwrite", (s) => s.put(item)).catch(() => undefined);
    }
  }
  // Keep the library bounded: oldest items leave first.
  const all = await loadLibrary().catch(() => [] as StoredMedia[]);
  for (const old of all.slice(MAX_LIBRARY_ITEMS)) {
    await libraryRequest("readwrite", (s) => s.delete(old.id)).catch(() => undefined);
  }
  return stored;
}

async function deleteFromLibrary(id: string): Promise<void> {
  if (typeof indexedDB === "undefined") return;
  await libraryRequest("readwrite", (s) => s.delete(id)).catch(() => undefined);
}

function toPicked(item: StoredMedia, url: string): PickedMedia {
  return {
    id: item.id,
    url,
    file: new File([item.blob], item.name, {
      type: item.type,
      lastModified: item.lastModified,
    }),
  };
}

function formatDuration(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds <= 0) return "";
  const m = Math.floor(seconds / 60);
  const s = Math.round(seconds % 60);
  return `${m}:${String(s).padStart(2, "0")}`;
}

function MediaTile({
  item,
  url,
  order,
  onToggle,
  onEdit,
  onDelete,
}: {
  item: StoredMedia;
  url: string;
  order: number;
  onToggle: () => void;
  onEdit?: () => void;
  onDelete: () => void;
}) {
  const [duration, setDuration] = useState(0);
  const isVideo = item.type.startsWith("video/");
  const selected = order >= 0;
  return (
    <div className="relative aspect-square overflow-hidden bg-black/5 dark:bg-white/5">
      <button
        type="button"
        onClick={onToggle}
        aria-pressed={selected}
        aria-label={`${selected ? "Deselect" : "Select"} ${item.name}`}
        className="block h-full w-full focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet"
      >
        {isVideo ? (
          <video
            src={url}
            muted
            playsInline
            preload="metadata"
            onLoadedMetadata={(e) => {
              const v = e.currentTarget;
              setDuration(v.duration || 0);
              try { v.currentTime = Math.min(0.1, (v.duration || 1) / 2); } catch { /* poster only */ }
            }}
            className={`h-full w-full object-cover transition-transform ${selected ? "scale-[0.94] rounded-[10px]" : ""}`}
          />
        ) : (
          // eslint-disable-next-line @next/next/no-img-element -- local blob thumbnail
          <img
            src={url}
            alt=""
            loading="lazy"
            draggable={false}
            className={`h-full w-full object-cover transition-transform ${selected ? "scale-[0.94] rounded-[10px]" : ""}`}
          />
        )}
      </button>
      {isVideo && (
        <span className="pointer-events-none absolute bottom-1 left-1 flex items-center gap-1 rounded-full bg-black/55 px-1.5 py-0.5 text-[11px] font-semibold text-white">
          <IconPlay className="h-3 w-3" />
          {formatDuration(duration)}
        </span>
      )}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute right-1.5 top-1.5 flex h-6 min-w-6 items-center justify-center rounded-full px-1 text-xs font-bold ring-2 ring-white ${
          selected ? "bg-vk-violet text-white" : "bg-black/25 text-transparent"
        }`}
      >
        {selected ? order + 1 : ""}
      </span>
      {selected && onEdit && item.type.startsWith("image/") && item.type !== "image/gif" && (
        <button
          type="button"
          onClick={onEdit}
          aria-label={`Edit ${item.name}`}
          className="absolute bottom-1.5 right-1.5 flex h-9 w-9 items-center justify-center rounded-full bg-black/60 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <IconEdit className="h-4 w-4" />
        </button>
      )}
      {!selected && (
        <button
          type="button"
          onClick={onDelete}
          aria-label={`Remove ${item.name} from this device library`}
          className="absolute bottom-1.5 right-1.5 flex h-8 w-8 items-center justify-center rounded-full bg-black/45 text-white opacity-80 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
        >
          <IconDelete className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}

export function MediaLibraryGrid({
  accept = "image/*,video/*",
  multiple = false,
  maxSelection = 10,
  selected,
  onSelectedChange,
  onEdit,
  cameraLabel = "Camera",
}: {
  accept?: string;
  multiple?: boolean;
  maxSelection?: number;
  selected: PickedMedia[];
  onSelectedChange: (next: PickedMedia[]) => void;
  onEdit?: (media: PickedMedia) => void;
  cameraLabel?: string;
}) {
  const [items, setItems] = useState<StoredMedia[]>([]);
  const [filter, setFilter] = useState<"all" | "image" | "video">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const galleryRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [urlMap, setUrlMap] = useState<Record<string, string>>({});
  const urlMapRef = useRef<Record<string, string>>({});
  const urlFor = useCallback((item: StoredMedia) => urlMap[item.id] ?? "", [urlMap]);
  const ensureUrls = useCallback((rows: StoredMedia[]) => {
    const next = { ...urlMapRef.current };
    let changed = false;
    for (const row of rows) {
      if (!next[row.id]) {
        next[row.id] = URL.createObjectURL(row.blob);
        changed = true;
      }
    }
    if (changed) {
      urlMapRef.current = next;
      setUrlMap(next);
    }
    return next;
  }, []);

  useEffect(() => {
    let cancelled = false;
    loadLibrary()
      .then((rows) => {
        if (!cancelled) {
          const kept = rows.filter((r) =>
            accepted(new File([r.blob], r.name, { type: r.type }), accept));
          ensureUrls(kept);
          setItems(kept);
        }
      })
      .catch(() => { if (!cancelled) setError("This device library could not be opened."); })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [accept, ensureUrls]);

  useEffect(() => () => {
    Object.values(urlMapRef.current).forEach((url) => URL.revokeObjectURL(url));
    urlMapRef.current = {};
  }, []);

  const visible = useMemo(
    () => items.filter((i) => filter === "all" || i.type.startsWith(`${filter}/`)),
    [items, filter],
  );
  const orderOf = (id: string) => selected.findIndex((s) => s.id === id);

  const toggle = (item: StoredMedia) => {
    setError("");
    const at = orderOf(item.id);
    if (at >= 0) {
      onSelectedChange(selected.filter((s) => s.id !== item.id));
      return;
    }
    const picked = toPicked(item, urlFor(item));
    if (!multiple) {
      onSelectedChange([picked]);
    } else if (selected.length >= maxSelection) {
      setError(`You can choose up to ${maxSelection} items.`);
    } else {
      onSelectedChange([...selected, picked]);
    }
  };

  const addFiles = async (list: FileList | null) => {
    if (!list?.length) return;
    setError("");
    const files = Array.from(list).filter((f) => accepted(f, accept));
    if (!files.length) {
      setError("That file type is not supported here.");
      return;
    }
    const stored = await saveToLibrary(files);
    const urls = ensureUrls(stored);
    setItems((prev) => {
      const byId = new Map(prev.map((i) => [i.id, i]));
      stored.forEach((i) => byId.set(i.id, i));
      return [...byId.values()].sort((a, b) => b.addedAt - a.addedAt);
    });
    const picked = stored.map((i) => toPicked(i, urls[i.id] ?? ""));
    if (!multiple) {
      onSelectedChange([picked[0]]);
    } else {
      const fresh = picked.filter((p) => orderOf(p.id) < 0);
      onSelectedChange([...selected, ...fresh].slice(0, maxSelection));
    }
  };

  const removeItem = async (item: StoredMedia) => {
    await deleteFromLibrary(item.id);
    setItems((prev) => prev.filter((i) => i.id !== item.id));
    onSelectedChange(selected.filter((s) => s.id !== item.id));
    const url = urlMapRef.current[item.id];
    if (url) {
      URL.revokeObjectURL(url);
      const next = { ...urlMapRef.current };
      delete next[item.id];
      urlMapRef.current = next;
      setUrlMap(next);
    }
  };

  const showVideoFilter = accept.includes("video");
  const showPhotoFilter = accept.includes("image");

  return (
    <div>
      <div className="flex items-center gap-2 px-1 pb-2">
        <label className="relative flex min-h-11 items-center gap-1 rounded-full bg-vk-highlight py-1 pl-4 pr-2 text-[15px] font-bold text-vk-text dark:bg-vk-dark-alt dark:text-vk-dark-text">
          <span className="sr-only">Media filter</span>
          <select
            value={filter}
            onChange={(e) => setFilter(e.target.value as typeof filter)}
            className="appearance-none bg-transparent pr-5 outline-none"
            aria-label="Media filter"
          >
            <option value="all">Recents</option>
            {showPhotoFilter && <option value="image">Photos</option>}
            {showVideoFilter && <option value="video">Videos</option>}
          </select>
          <IconChevronDown className="pointer-events-none absolute right-2 h-4 w-4" />
        </label>
        <span className="text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
          {selected.length ? `${selected.length} selected` : "On this device"}
        </span>
      </div>

      <div className="grid grid-cols-3 gap-[2px] sm:grid-cols-4">
        <button
          type="button"
          onClick={() => cameraRef.current?.click()}
          className="flex aspect-square flex-col items-center justify-center gap-2 bg-black text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet"
        >
          <IconCamera className="h-8 w-8" />
          <span className="text-xs font-semibold">{cameraLabel}</span>
        </button>
        <button
          type="button"
          onClick={() => galleryRef.current?.click()}
          className="flex aspect-square flex-col items-center justify-center gap-2 bg-vk-highlight text-vk-text focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-vk-violet dark:bg-vk-dark-alt dark:text-vk-dark-text"
        >
          <IconGallery className="h-8 w-8 text-vk-violet-ink dark:text-vk-violet-light" />
          <span className="px-2 text-center text-xs font-semibold">Add from device</span>
        </button>
        {visible.map((item) => (
          <MediaTile
            key={item.id}
            item={item}
            url={urlFor(item)}
            order={orderOf(item.id)}
            onToggle={() => toggle(item)}
            onEdit={onEdit ? () => onEdit(toPicked(item, urlFor(item))) : undefined}
            onDelete={() => void removeItem(item)}
          />
        ))}
      </div>

      {loading && (
        <p className="px-1 py-4 text-sm text-vk-text-alt dark:text-vk-dark-muted">
          Opening your media library…
        </p>
      )}
      {!loading && visible.length === 0 && (
        <p className="px-1 py-4 text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
          Nothing here yet. Browsers cannot read your gallery on their
          own, so choose photos or videos once with Add from device;
          they stay in this device library for next time and are not
          uploaded until you post or send them.
        </p>
      )}
      {error && (
        <p role="alert" className="px-1 py-3 text-sm font-medium text-vk-error dark:text-vk-error-light">
          {error}
        </p>
      )}

      <input
        ref={galleryRef}
        type="file"
        accept={accept}
        multiple={multiple}
        hidden
        aria-label="Add media from this device"
        onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }}
      />
      <input
        ref={cameraRef}
        type="file"
        accept={accept}
        capture="environment"
        hidden
        aria-label="Use camera"
        onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }}
      />
    </div>
  );
}

const FILTERS: { label: string; css: string }[] = [
  { label: "Normal", css: "" },
  { label: "Vivid", css: "saturate(1.35) contrast(1.08)" },
  { label: "Warm", css: "sepia(0.28) saturate(1.15) hue-rotate(-8deg)" },
  { label: "Cool", css: "saturate(0.92) hue-rotate(12deg) brightness(1.03)" },
  { label: "Mono", css: "grayscale(1) contrast(1.08)" },
  { label: "Fade", css: "contrast(0.88) brightness(1.08) saturate(0.82)" },
];

export function ImageEditorSheet({
  file,
  title = "Edit photo",
  aspects = POST_ASPECTS,
  initialAspect,
  circular = false,
  confirmLabel = "Done",
  onCancel,
  onDone,
}: {
  file: File;
  title?: string;
  aspects?: MediaAspect[];
  initialAspect?: number | null;
  circular?: boolean;
  confirmLabel?: string;
  onCancel: () => void;
  onDone: (file: File) => void;
}) {
  const url = useMemo(() => URL.createObjectURL(file), [file]);
  const [natural, setNatural] = useState<{ w: number; h: number } | null>(null);
  const [aspect, setAspect] = useState<number | null>(
    initialAspect === undefined ? aspects[0]?.value ?? null : initialAspect,
  );
  const [zoom, setZoom] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const [rotation, setRotation] = useState(0);
  const [filter, setFilter] = useState(0);
  const [brightness, setBrightness] = useState(100);
  const [contrast, setContrast] = useState(100);
  const [saturation, setSaturation] = useState(100);
  const [stageW, setStageW] = useState(360);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const stageRef = useRef<HTMLDivElement>(null);
  const pointersRef = useRef(new Map<number, { x: number; y: number }>());
  const pinchRef = useRef<{ dist: number; zoom: number } | null>(null);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setNatural({ w: img.naturalWidth, h: img.naturalHeight });
    img.onerror = () => setError("That image could not be opened for editing.");
    img.src = url;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStageW(el.clientWidth || 360);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const effectiveAspect = aspect ?? (natural ? natural.w / natural.h : 1);
  const frameW = Math.min(stageW, 520 * effectiveAspect);
  const stageH = frameW / effectiveAspect;
  const effW = natural ? (rotation % 180 === 0 ? natural.w : natural.h) : 1;
  const effH = natural ? (rotation % 180 === 0 ? natural.h : natural.w) : 1;
  const baseScale = natural ? Math.max(frameW / effW, stageH / effH) : 1;
  const displayW = effW * baseScale * zoom;
  const displayH = effH * baseScale * zoom;

  const clampOffset = useCallback(
    (next: { x: number; y: number }, nextZoom = zoom) => {
      if (!natural) return next;
      const w = effW * baseScale * nextZoom;
      const h = effH * baseScale * nextZoom;
      const maxX = Math.max(0, (w - frameW) / 2);
      const maxY = Math.max(0, (h - stageH) / 2);
      return {
        x: Math.min(maxX, Math.max(-maxX, next.x)),
        y: Math.min(maxY, Math.max(-maxY, next.y)),
      };
    },
    [baseScale, effH, effW, frameW, natural, stageH, zoom],
  );

  const shownOffset = clampOffset(offset);

  const cssFilter = [
    FILTERS[filter]?.css,
    `brightness(${brightness}%)`,
    `contrast(${contrast}%)`,
    `saturate(${saturation}%)`,
  ].filter(Boolean).join(" ");

  const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2) {
      const [a, b] = [...pointersRef.current.values()];
      pinchRef.current = { dist: Math.hypot(a.x - b.x, a.y - b.y), zoom };
    }
  };
  const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const prev = pointersRef.current.get(e.pointerId);
    if (!prev) return;
    const dx = e.clientX - prev.x;
    const dy = e.clientY - prev.y;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    if (pointersRef.current.size === 2 && pinchRef.current) {
      const [a, b] = [...pointersRef.current.values()];
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const nextZoom = Math.min(4, Math.max(1,
        pinchRef.current.zoom * (dist / Math.max(1, pinchRef.current.dist))));
      setZoom(nextZoom);
      setOffset((o) => clampOffset({ x: o.x + dx / 2, y: o.y + dy / 2 }, nextZoom));
    } else if (pointersRef.current.size === 1) {
      setOffset((o) => clampOffset({ x: o.x + dx, y: o.y + dy }));
    }
  };
  const endPointer = (e: ReactPointerEvent<HTMLDivElement>) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchRef.current = null;
  };

  const apply = async () => {
    if (!natural || busy) return;
    setBusy(true);
    setError("");
    try {
      const img = new Image();
      img.src = url;
      await img.decode();
      const outW = Math.round(Math.min(1440, Math.max(720, stageW * 3)));
      const outH = Math.round(outW / effectiveAspect);
      const scale = outW / frameW;
      const canvas = document.createElement("canvas");
      canvas.width = outW;
      canvas.height = outH;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas is not available on this device.");
      ctx.fillStyle = "#ffffff";
      ctx.fillRect(0, 0, outW, outH);
      ctx.filter = cssFilter;
      ctx.translate(outW / 2 + shownOffset.x * scale, outH / 2 + shownOffset.y * scale);
      ctx.rotate((rotation * Math.PI) / 180);
      const drawW = natural.w * baseScale * zoom * scale;
      const drawH = natural.h * baseScale * zoom * scale;
      ctx.drawImage(img, -drawW / 2, -drawH / 2, drawW, drawH);
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new Error("The edited photo could not be created.");
      const base = file.name.replace(/\.[^.]+$/, "") || "photo";
      onDone(new File([blob], `${base}-edited.jpg`, {
        type: "image/jpeg",
        lastModified: Date.now(),
      }));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Editing failed. Try again.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] flex flex-col bg-black text-white" role="dialog" aria-modal="true" aria-label={title}>
      <div className="flex items-center gap-2 px-3 pb-2 pt-[calc(0.75rem+env(safe-area-inset-top))]">
        <button type="button" onClick={onCancel} aria-label="Cancel editing"
          className="flex h-11 w-11 items-center justify-center rounded-full bg-white/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
          <IconX className="h-5 w-5" />
        </button>
        <h2 className="min-w-0 flex-1 text-center text-base font-bold">{title}</h2>
        <button type="button" disabled={!natural || busy} onClick={() => void apply()}
          className="min-h-11 rounded-full bg-vk-violet px-5 text-sm font-bold disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
          {busy ? "Saving…" : confirmLabel}
        </button>
      </div>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto">
        <div
          ref={stageRef}
          className="relative mx-auto shrink-0 touch-none select-none overflow-hidden bg-neutral-900"
          style={{ width: frameW, height: stageH }}
          onPointerDown={onPointerDown}
          onPointerMove={onPointerMove}
          onPointerUp={endPointer}
          onPointerCancel={endPointer}
          onWheel={(e) => {
            const nextZoom = Math.min(4, Math.max(1, zoom * (e.deltaY < 0 ? 1.08 : 0.92)));
            setZoom(nextZoom);
            setOffset((o) => clampOffset(o, nextZoom));
          }}
          aria-label="Crop area. Drag to move the photo, pinch to zoom."
        >
          {url && natural && (
            // eslint-disable-next-line @next/next/no-img-element -- local editor preview
            <img
              src={url}
              alt=""
              draggable={false}
              className="pointer-events-none absolute left-1/2 top-1/2 max-w-none"
              style={{
                width: rotation % 180 === 0 ? displayW : displayH,
                height: rotation % 180 === 0 ? displayH : displayW,
                filter: cssFilter,
                transform: `translate(calc(-50% + ${shownOffset.x}px), calc(-50% + ${shownOffset.y}px)) rotate(${rotation}deg)`,
              }}
            />
          )}
          <div aria-hidden="true" className="pointer-events-none absolute inset-0">
            <span className="absolute bottom-0 left-1/3 top-0 w-px bg-white/45" />
            <span className="absolute bottom-0 left-2/3 top-0 w-px bg-white/45" />
            <span className="absolute left-0 right-0 top-1/3 h-px bg-white/45" />
            <span className="absolute left-0 right-0 top-2/3 h-px bg-white/45" />
            <span className="absolute left-2 top-2 h-6 w-6 border-l-[3px] border-t-[3px] border-white" />
            <span className="absolute right-2 top-2 h-6 w-6 border-r-[3px] border-t-[3px] border-white" />
            <span className="absolute bottom-2 left-2 h-6 w-6 border-b-[3px] border-l-[3px] border-white" />
            <span className="absolute bottom-2 right-2 h-6 w-6 border-b-[3px] border-r-[3px] border-white" />
            {circular && (
              <span className="absolute inset-[7%] rounded-full border-2 border-white/80 shadow-[0_0_0_999px_rgba(0,0,0,0.35)]" />
            )}
          </div>
          {!natural && !error && (
            <p className="absolute inset-0 flex items-center justify-center text-sm text-white/70">
              Opening photo…
            </p>
          )}
        </div>

        <div className="mx-auto w-full max-w-[560px] px-4 pb-[calc(1rem+env(safe-area-inset-bottom))] pt-3">
          <p className="text-center text-[13px] text-white/65">
            Drag to move · pinch to zoom
          </p>
          <div className="mt-3 flex flex-wrap items-center justify-center gap-2" role="group" aria-label="Crop ratio">
            {aspects.map((a) => (
              <button key={a.label} type="button" aria-pressed={aspect === a.value}
                onClick={() => { setAspect(a.value); setZoom(1); setOffset({ x: 0, y: 0 }); }}
                className={`min-h-11 rounded-full px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${aspect === a.value ? "bg-white text-black" : "bg-white/12 text-white"}`}>
                {a.label}
              </button>
            ))}
            <button type="button" aria-label="Rotate photo"
              onClick={() => { setRotation((r) => (r + 90) % 360); setZoom(1); setOffset({ x: 0, y: 0 }); }}
              className="min-h-11 rounded-full bg-white/12 px-4 text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white">
              Rotate
            </button>
          </div>

          <div className="mt-4 flex gap-2 overflow-x-auto pb-1" role="group" aria-label="Photo filter">
            {FILTERS.map((f, i) => (
              <button key={f.label} type="button" aria-pressed={filter === i}
                onClick={() => setFilter(i)}
                className={`shrink-0 rounded-2xl p-1 text-center focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white ${filter === i ? "bg-white text-black" : "text-white"}`}>
                {url && (
                  // eslint-disable-next-line @next/next/no-img-element -- local filter preview
                  <img src={url} alt="" className="h-14 w-14 rounded-xl object-cover"
                    style={{ filter: f.css || undefined }} />
                )}
                <span className="block py-1 text-xs font-semibold">{f.label}</span>
              </button>
            ))}
          </div>

          {([
            ["Brightness", brightness, setBrightness],
            ["Contrast", contrast, setContrast],
            ["Saturation", saturation, setSaturation],
          ] as const).map(([label, value, setter]) => (
            <label key={label} className="mt-2 flex min-h-11 items-center gap-3 text-sm font-semibold">
              <span className="w-24 shrink-0">{label}</span>
              <input type="range" min={50} max={150} value={value}
                onChange={(e) => setter(Number(e.target.value))}
                aria-label={label} className="min-w-0 flex-1 accent-vk-violet" />
              <span className="w-10 text-right tabular-nums text-white/70">{value}</span>
            </label>
          ))}

          {error && <p role="alert" className="mt-3 text-sm font-medium text-red-300">{error}</p>}
        </div>
      </div>
    </div>
  );
}

export function MediaPickerSheet({
  open,
  title = "Choose photo or video",
  accept = "image/*,video/*",
  multiple = false,
  maxSelection = 10,
  editor = false,
  aspects = POST_ASPECTS,
  initialAspect,
  circular = false,
  confirmLabel = "Next",
  onClose,
  onPick,
}: {
  open: boolean;
  title?: string;
  accept?: string;
  multiple?: boolean;
  maxSelection?: number;
  editor?: boolean;
  aspects?: MediaAspect[];
  initialAspect?: number | null;
  circular?: boolean;
  confirmLabel?: string;
  onClose: () => void;
  onPick: (files: File[]) => void;
}) {
  const [selected, setSelected] = useState<PickedMedia[]>([]);
  const [editing, setEditing] = useState(false);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setSelected([]);
      setEditing(false);
    }
  }

  useEffect(() => {
    if (!open) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.body.style.overflow = previous; };
  }, [open]);

  if (!open) return null;
  const first = selected[0];
  const firstIsImage = first
    ? mediaTypeOf(first.file).startsWith("image/") && mediaTypeOf(first.file) !== "image/gif"
    : false;

  const confirm = () => {
    if (!selected.length) return;
    if (editor && selected.length === 1 && firstIsImage) {
      setEditing(true);
      return;
    }
    onPick(selected.map((s) => s.file));
  };

  return (
    <div className="fixed inset-0 z-[110]" role="dialog" aria-modal="true" aria-label={title}>
      <button type="button" aria-hidden="true" tabIndex={-1} onClick={onClose}
        className="absolute inset-0 cursor-default bg-black/60" />
      <div className="dx-sheet-up absolute inset-x-0 bottom-0 flex max-h-[94dvh] flex-col overflow-hidden rounded-t-3xl bg-white shadow-vk-over-dark dark:bg-vk-dark-card sm:inset-x-auto sm:bottom-auto sm:left-1/2 sm:top-1/2 sm:max-h-[92dvh] sm:w-full sm:max-w-[620px] sm:-translate-x-1/2 sm:-translate-y-1/2 sm:rounded-3xl">
        <div className="flex items-center gap-2 px-3 pb-1 pt-2">
          <button type="button" onClick={onClose} aria-label="Close media picker"
            className="dx-icon-btn shrink-0">
            <IconX className="h-5 w-5" />
          </button>
          <h2 className="min-w-0 flex-1 truncate text-center text-base font-bold text-vk-text dark:text-vk-dark-text">
            {title}
          </h2>
          <button type="button" disabled={!selected.length} onClick={confirm}
            className="min-h-11 shrink-0 rounded-full bg-vk-violet px-5 text-sm font-bold text-white disabled:opacity-40 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-violet">
            {confirmLabel}
          </button>
        </div>

        <div className="min-h-0 overflow-y-auto px-2 pb-[calc(0.75rem+env(safe-area-inset-bottom))]">
          {first && (
            <div className="relative mb-2 overflow-hidden rounded-2xl bg-black">
              {mediaTypeOf(first.file).startsWith("video/") ? (
                <video src={first.url} controls playsInline preload="metadata"
                  className="max-h-[38dvh] w-full object-contain" />
              ) : (
                // eslint-disable-next-line @next/next/no-img-element -- local selected preview
                <img src={first.url} alt="Selected media preview"
                  className="max-h-[38dvh] w-full object-cover" />
              )}
              {selected.length > 1 && (
                <span className="absolute bottom-2 right-2 rounded-full bg-black/65 px-2.5 py-1 text-xs font-bold text-white">
                  {selected.length} selected
                </span>
              )}
              {editor && firstIsImage && selected.length === 1 && (
                <span className="absolute bottom-2 left-2 flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-xs font-semibold text-white">
                  <IconCheck className="h-3.5 w-3.5" /> Tap {confirmLabel} to crop
                </span>
              )}
            </div>
          )}
          <MediaLibraryGrid
            accept={accept}
            multiple={multiple}
            maxSelection={maxSelection}
            selected={selected}
            onSelectedChange={setSelected}
          />
        </div>
      </div>

      {editing && first && (
        <ImageEditorSheet
          file={first.file}
          aspects={aspects}
          initialAspect={initialAspect}
          circular={circular}
          onCancel={() => setEditing(false)}
          onDone={(file) => {
            setEditing(false);
            onPick([file]);
          }}
        />
      )}
    </div>
  );
}
