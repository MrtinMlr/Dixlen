import { useId, type ReactNode } from "react";
import { HexPattern } from "./HexPattern";

// Shared page banner — the template's signature moment: violet→cyan
// gradient + hex-pattern field with a flat illustration on the left.
// Every directory/feed page uses this one banner; the forums page already
// had the gradient+pattern, the rest were flat violet. The art is drawn
// inline (no external assets), hidden below sm so phones start with the
// title, not a picture.

export type BannerArtKind =
  | "feed"
  | "groups"
  | "members"
  | "friends"
  | "forums"
  | "shop"
  | "default";

const HEART_PATH =
  "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";
const STAR_PATH =
  "M12 17.27L18.18 21l-1.64-7.03L22 9.24l-7.19-.61L12 2 9.19 8.63 2 9.24l5.46 4.73L5.82 21z";

function BannerArt({ kind }: { kind: BannerArtKind }) {
  return (
    <svg
      viewBox="0 0 200 120"
      aria-hidden="true"
      className="h-full w-full"
    >
      {kind === "feed" && (
        <g>
          <rect x="22" y="16" width="106" height="66" rx="8" fill="#ffffff" opacity="0.95" />
          <rect x="30" y="24" width="90" height="42" rx="4" fill="#615DFA" opacity="0.35" />
          <rect x="66" y="82" width="18" height="12" fill="#ffffff" opacity="0.95" />
          <rect x="50" y="94" width="50" height="7" rx="3.5" fill="#ffffff" opacity="0.95" />
          <circle cx="158" cy="32" r="21" fill="#FD4350" />
          <path d={HEART_PATH} transform="translate(146 20) scale(1)" fill="#ffffff" />
          <circle cx="170" cy="90" r="15" fill="#ffffff" />
          <path d={STAR_PATH} transform="translate(158 78) scale(1)" fill="#615DFA" />
        </g>
      )}
      {kind === "groups" && (
        <g fill="none" stroke="#ffffff" strokeWidth="3">
          <circle cx="96" cy="60" r="44" opacity="0.95" />
          <ellipse cx="96" cy="60" rx="44" ry="18" opacity="0.7" />
          <ellipse cx="96" cy="60" rx="18" ry="44" opacity="0.7" />
          <line x1="52" y1="60" x2="140" y2="60" opacity="0.7" />
          <circle cx="152" cy="88" r="13" fill="#FD4350" stroke="none" />
          <path d={HEART_PATH} transform="translate(143 79) scale(0.75)" fill="#ffffff" stroke="none" />
        </g>
      )}
      {kind === "members" && (
        <g>
          <circle cx="142" cy="52" r="17" fill="#ffffff" opacity="0.65" />
          <path d="M112 110c0-17 13-28 30-28s30 11 30 28z" fill="#ffffff" opacity="0.65" />
          <circle cx="76" cy="46" r="23" fill="#ffffff" opacity="0.95" />
          <path d="M36 110c0-23 18-38 40-38s40 15 40 38z" fill="#ffffff" opacity="0.95" />
        </g>
      )}
      {kind === "friends" && (
        <g>
          <rect x="24" y="24" width="92" height="54" rx="14" fill="#ffffff" opacity="0.95" />
          <path d="M40 78l-4 16 20-16z" fill="#ffffff" opacity="0.95" />
          <circle cx="48" cy="51" r="4.5" fill="#615DFA" />
          <circle cx="66" cy="51" r="4.5" fill="#615DFA" />
          <circle cx="84" cy="51" r="4.5" fill="#615DFA" />
          <rect x="102" y="60" width="76" height="42" rx="14" fill="#ffffff" opacity="0.65" />
          <path d="M162 102l4 12-18-12z" fill="#ffffff" opacity="0.65" />
        </g>
      )}
      {kind === "forums" && (
        <g>
          <circle cx="48" cy="34" r="14" fill="#ffffff" opacity="0.95" />
          <rect x="70" y="22" width="104" height="12" rx="6" fill="#ffffff" opacity="0.95" />
          <rect x="70" y="40" width="76" height="10" rx="5" fill="#ffffff" opacity="0.65" />
          <circle cx="48" cy="82" r="14" fill="#ffffff" opacity="0.7" />
          <rect x="70" y="70" width="88" height="12" rx="6" fill="#ffffff" opacity="0.7" />
          <rect x="70" y="88" width="60" height="10" rx="5" fill="#ffffff" opacity="0.5" />
        </g>
      )}
      {kind === "shop" && (
        <g>
          <path d="M76 52v-8a24 24 0 0 1 48 0v8" fill="none" stroke="#ffffff" strokeWidth="6" opacity="0.95" />
          <rect x="58" y="48" width="84" height="62" rx="10" fill="#ffffff" opacity="0.95" />
          <path d={HEART_PATH} transform="translate(88 62) scale(1)" fill="#FD4350" />
        </g>
      )}
      {kind === "default" && (
        <g fill="#ffffff">
          <polygon points="100,14 133,33 133,71 100,90 67,71 67,33" opacity="0.95" />
          <polygon points="52,56 73,68 73,92 52,104 31,92 31,68" opacity="0.6" />
          <polygon points="150,56 171,68 171,92 150,104 129,92 129,68" opacity="0.6" />
        </g>
      )}
    </svg>
  );
}

export function PageBanner({
  title,
  subtitle,
  art = "default",
  action,
}: {
  title: string;
  subtitle?: string;
  art?: BannerArtKind;
  action?: ReactNode;
}) {
  const patternId = useId().replace(/:/g, "");
  return (
    <section className="relative min-h-[120px] overflow-hidden rounded-xl bg-gradient-to-r from-vk-violet to-vk-cyan px-6 py-6 sm:min-h-[160px] sm:px-8 sm:py-8">
      <HexPattern id={patternId} opacity={0.14} />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute left-4 top-1/2 hidden h-[120px] w-[190px] -translate-y-1/2 sm:block"
      >
        <BannerArt kind={art} />
      </div>
      <div className="relative flex flex-wrap items-end justify-between gap-4 sm:pl-48">
        <div className="min-w-0">
          <h1 className="text-2xl font-bold text-white sm:text-4xl">{title}</h1>
          {subtitle ? (
            <p className="mt-2 hidden text-base font-medium text-white/90 sm:block">
              {subtitle}
            </p>
          ) : null}
        </div>
        {action}
      </div>
    </section>
  );
}
