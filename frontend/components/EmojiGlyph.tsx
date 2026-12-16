"use client";

// Consistent emoji artwork everywhere (picker, reactions, chat text):
// Twemoji (Twitter's open emoji set, CC BY 4.0 - attribution on the
// credits page), the same open provider family vanniktech/Emoji ships
// as its Twitter provider. Apple/iOS emoji artwork is proprietary and
// is deliberately not bundled. Stored text stays plain Unicode; only
// rendering swaps glyphs for images, with native fallback on error.

import { useState, type ReactNode } from "react";

const CDN = "https://cdn.jsdelivr.net/gh/twitter/twemoji@v14.0.2/assets/svg/";

export function emojiFile(glyph: string): string {
  const cps = [...glyph].map((c) => c.codePointAt(0)!.toString(16));
  const keep = cps.includes("200d") ? cps : cps.filter((c) => c !== "fe0f");
  return keep.join("-") + ".svg";
}

export function EmojiImg({
  glyph,
  size = 24,
  className = "",
}: {
  glyph: string;
  size?: number;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed) {
    return (
      <span aria-hidden="true" style={{ fontSize: size, lineHeight: 1 }} className={className}>
        {glyph}
      </span>
    );
  }
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={CDN + emojiFile(glyph)}
      alt={glyph}
      width={size}
      height={size}
      loading="lazy"
      draggable={false}
      onError={() => setFailed(true)}
      className={`inline-block shrink-0 align-[-0.18em] ${className}`}
      style={{ width: size, height: size }}
    />
  );
}

const EMOJI_RE =
  /(\p{Extended_Pictographic}(?:\uFE0F|\u200D\p{Extended_Pictographic}\uFE0F?|[\u{1F3FB}-\u{1F3FF}])*(?:\u200D\p{Extended_Pictographic}(?:\uFE0F|[\u{1F3FB}-\u{1F3FF}])?)*|[\u{1F1E6}-\u{1F1FF}]{2}|[#*0-9]\uFE0F?\u20E3)/gu;

/** Plain text with emoji rendered as consistent Twemoji images. */
export function EmojiText({ text }: { text: string }): ReactNode {
  if (!text) return text;
  const parts: ReactNode[] = [];
  let last = 0;
  let i = 0;
  for (const m of text.matchAll(EMOJI_RE)) {
    const at = m.index ?? 0;
    if (at > last) parts.push(text.slice(last, at));
    parts.push(
      <EmojiImg key={i++} glyph={m[0]} size={19} className="mx-[0.5px]" />,
    );
    last = at + m[0].length;
  }
  if (!parts.length) return text;
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
