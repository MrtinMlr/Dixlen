"use client";

// Dixlen logo: geometric D with diagonal cut (variant A, chosen
// 2026-12-13). Inline SVG so it is crisp at every size and needs no
// image request; the same geometry lives in public/logo.svg for
// favicon/manifest generation (scripts/generate-icons.mjs).
import { useId } from "react";

export function DixlenLogo({ className = "h-9 w-9" }: { className?: string }) {
  // Unique mask id per instance: the badge puts many logos on one
  // page, and duplicate ids would all resolve to the first mask.
  const maskId = useId().replace(/[^a-zA-Z0-9]/g, "");
  return (
    <svg viewBox="0 0 100 100" className={className} role="img" aria-label="Dixlen">
      <rect width="100" height="100" rx="22" fill="#615DFA" />
      <mask id={maskId}>
        <rect width="100" height="100" fill="#fff" />
        <rect x="-30" y="46.5" width="160" height="7" fill="#000" transform="rotate(-35 50 50)" />
      </mask>
      <path
        fillRule="evenodd"
        fill="#fff"
        mask={`url(#${maskId})`}
        d="M24 14 H50 A36 36 0 0 1 50 86 H24 Z M39 29 H50 A21 21 0 0 1 50 71 H39 Z"
      />
    </svg>
  );
}
