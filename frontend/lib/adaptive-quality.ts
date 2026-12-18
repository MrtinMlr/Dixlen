// Adaptive Reels quality: the pure decision logic behind the
// player in app/reels/page.tsx. The backend may attach transcoded
// variants to a post as
//   media_variants?: { label, height, url }[]
// (360p / 720p renditions of the same reel); `media_url` stays the
// original. Old reels have no variants and always play the
// original. This module only decides WHICH url a quality level
// maps to and where Auto starts -- stall detection, src switching
// and position preservation live in the player component.

export type QualityPref = "auto" | "360" | "720" | "original";
export type QualityLevel = Exclude<QualityPref, "auto">;

export interface MediaVariant {
  label: string;
  height: number;
  url: string;
}

export const QUALITY_PREF_KEY = "dixlen:reels-quality";

export const QUALITY_OPTIONS: { value: QualityPref; label: string }[] = [
  { value: "auto", label: "Auto" },
  { value: "360", label: "360p" },
  { value: "720", label: "720p" },
  { value: "original", label: "Original" },
];

const LEVEL_RANK: Record<QualityLevel, number> = {
  "360": 0,
  "720": 1,
  original: 2,
};

export function qualityRank(level: QualityLevel): number {
  return LEVEL_RANK[level];
}

export function nextLowerQuality(level: QualityLevel): QualityLevel | null {
  if (level === "original") return "720";
  if (level === "720") return "360";
  return null;
}

export function nextHigherQuality(level: QualityLevel): QualityLevel | null {
  if (level === "360") return "720";
  if (level === "720") return "original";
  return null;
}

export function parseQualityPref(raw: unknown): QualityPref {
  return raw === "360" || raw === "720" || raw === "original"
    ? raw
    : "auto";
}

export function loadQualityPref(): QualityPref {
  try {
    return parseQualityPref(window.localStorage.getItem(QUALITY_PREF_KEY));
  } catch {
    return "auto";
  }
}

export function saveQualityPref(pref: QualityPref): void {
  try {
    window.localStorage.setItem(QUALITY_PREF_KEY, pref);
  } catch {
    /* preference just won't survive a reload */
  }
}

/** The slice of navigator.connection the player reads (not in the
 *  standard TS DOM lib, and absent in Safari/Firefox). */
export interface NetworkInformationLike {
  downlink?: number;
  effectiveType?: string;
  saveData?: boolean;
  addEventListener?: (type: "change", listener: () => void) => void;
  removeEventListener?: (type: "change", listener: () => void) => void;
}

export function getConnection(): NetworkInformationLike | null {
  try {
    const nav = navigator as Navigator & {
      connection?: NetworkInformationLike;
    };
    return nav.connection ?? null;
  } catch {
    return null;
  }
}

/**
 * Where Auto starts, from the browser's own connection estimate:
 * data-saver or a 2G-class link starts at 360p, a fast 4G link
 * (downlink >= 5 Mbps) at Original, everything else -- including
 * browsers that expose no connection info at all -- at 720p, the
 * safe middle that never pulls a huge original on an unknown
 * link. Stall/buffer evidence in the player moves it from there.
 */
export function initialAutoQuality(
  connection: NetworkInformationLike | null = getConnection(),
): QualityLevel {
  if (!connection) return "720";
  if (connection.saveData) return "360";
  const type = connection.effectiveType;
  if (type === "slow-2g" || type === "2g") return "360";
  const downlink = connection.downlink;
  if (typeof downlink === "number" && Number.isFinite(downlink)) {
    if (downlink < 1.2) return "360";
    if (downlink < 5) return "720";
    // A 3G-class estimate caps at 720p however optimistic the
    // downlink number is; sustained buffering can still raise it.
    return type === "3g" ? "720" : "original";
  }
  if (type === "3g") return "360";
  return "720";
}

/**
 * The highest level sustained-fast-buffer upgrades may reach.
 * Data-saver and 2G-class links stay at 360p no matter how well
 * one reel buffered; a 3G-class estimate caps at 720p.
 */
export function autoQualityCeiling(
  connection: NetworkInformationLike | null = getConnection(),
): QualityLevel {
  if (!connection) return "original";
  if (connection.saveData) return "360";
  const type = connection.effectiveType;
  if (type === "slow-2g" || type === "2g") return "360";
  if (type === "3g") return "720";
  return "original";
}

/**
 * Normalize whatever the backend sent into clean variants sorted
 * by height ascending. Entries without a usable url are dropped;
 * a missing height is recovered from a numeric label ("360p").
 */
export function normalizeMediaVariants(raw: unknown): MediaVariant[] {
  if (!Array.isArray(raw)) return [];
  const byUrl = new Map<string, MediaVariant>();
  for (const entry of raw) {
    if (!entry || typeof entry !== "object") continue;
    const { label, height, url } = entry as Partial<MediaVariant>;
    if (typeof url !== "string" || !url.trim()) continue;
    const cleanUrl = url.trim();
    const labelText = typeof label === "string" ? label.trim() : "";
    let cleanHeight =
      typeof height === "number" && Number.isFinite(height) && height > 0
        ? Math.round(height)
        : 0;
    if (!cleanHeight) {
      const fromLabel = Number.parseInt(labelText, 10);
      if (Number.isFinite(fromLabel) && fromLabel > 0) cleanHeight = fromLabel;
    }
    if (!cleanHeight) continue;
    if (!byUrl.has(cleanUrl)) {
      byUrl.set(cleanUrl, {
        label: labelText || `${cleanHeight}p`,
        height: cleanHeight,
        url: cleanUrl,
      });
    }
  }
  return [...byUrl.values()].sort((a, b) => a.height - b.height);
}

export interface ChosenSource {
  url: string;
  /** The level the chosen url actually is (a 360p request served
   *  by the only variant, a 720p one, reports "720"). */
  level: QualityLevel;
  /** Display label: "360p", "720p", "Original", ... */
  label: string;
  height: number | null;
}

function variantLabel(variant: MediaVariant): string {
  // Backend label is authoritative; just make a bare "360" read
  // as "360p" next to the other options.
  return /^\d+$/.test(variant.label) ? `${variant.label}p` : variant.label;
}

function levelForHeight(height: number): QualityLevel {
  if (height <= 360) return "360";
  if (height <= 720) return "720";
  return "original";
}

/**
 * The single url to load for a quality level: the largest variant
 * at or below the target height, else the smallest variant above
 * it (still cheaper than the original), else the original itself.
 * "original" and variant-less old reels always resolve to
 * `originalUrl`.
 */
export function pickQualitySource(
  variants: MediaVariant[],
  originalUrl: string | null | undefined,
  level: QualityLevel,
): ChosenSource | null {
  if (level !== "original" && variants.length > 0) {
    const target = level === "360" ? 360 : 720;
    const atOrBelow = variants.filter((v) => v.height <= target);
    const variant =
      atOrBelow.length > 0
        ? atOrBelow[atOrBelow.length - 1]
        : variants[0];
    return {
      url: variant.url,
      level: levelForHeight(variant.height),
      label: variantLabel(variant),
      height: variant.height,
    };
  }
  if (!originalUrl) {
    // No original url but variants exist: the largest variant is
    // the best available source rather than a dead stage.
    const variant = variants[variants.length - 1];
    if (!variant) return null;
    return {
      url: variant.url,
      level: levelForHeight(variant.height),
      label: variantLabel(variant),
      height: variant.height,
    };
  }
  return { url: originalUrl, level: "original", label: "Original", height: null };
}

/**
 * Current-quality status for the menus: "Auto · 360p" while Auto
 * is adapting, the plain label for a manual choice, and an honest
 * "360p · Original" when the reel has no variant to serve the
 * manual choice with.
 */
export function formatQualityStatus(
  pref: QualityPref,
  chosen: Pick<ChosenSource, "level" | "label">,
): string {
  if (pref === "auto") return `Auto · ${chosen.label}`;
  if (pref === chosen.level) return chosen.label;
  const wanted = QUALITY_OPTIONS.find((o) => o.value === pref)?.label ?? pref;
  return `${wanted} · ${chosen.label}`;
}
