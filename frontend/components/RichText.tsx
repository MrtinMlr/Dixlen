"use client";

// Linkified plain text for captions, bios and comments: @mentions
// go to the profile, #hashtags open hashtag search, and http(s)/www
// URLs open externally. Everything else stays literal text (React
// escaping; no HTML is ever injected). A mention glued to a word or
// an email address is not a mention, and a # inside a URL is part of
// that URL because URLs match first.
import Link from "next/link";
import { profileHref } from "../lib/profile-link";

const TOKEN_RE =
  /(https?:\/\/[^\s<>"')\]]+|www\.[^\s<>"')\]]+|@[A-Za-z0-9_]{2,30}|#[\p{L}\p{N}_]{1,64})/gu;

const LINK_CLS =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light break-all";

function trimUrlPunctuation(url: string): [string, string] {
  let end = url.length;
  while (end > 0 && /[.,;:!?]$/.test(url.slice(0, end))) end -= 1;
  // A closing paren that balances an opening one stays in the URL.
  while (
    end > 0 &&
    url[end - 1] === ")" &&
    !url.slice(0, end).includes("(")
  ) {
    end -= 1;
  }
  return [url.slice(0, end), url.slice(end)];
}

export function RichText({ text }: { text: string }) {
  const parts: React.ReactNode[] = [];
  let last = 0;
  let key = 0;
  for (const match of text.matchAll(TOKEN_RE)) {
    const token = match[0];
    const index = match.index ?? 0;
    const before = index > 0 ? text[index - 1] : "";
    // "@" after a word character is an email/glued handle; "#" after
    // a word character is glued text, not a hashtag.
    if (
      (token.startsWith("@") || token.startsWith("#")) &&
      /[\p{L}\p{N}_]/u.test(before)
    ) {
      continue;
    }
    if (index > last) parts.push(text.slice(last, index));
    if (token.startsWith("@")) {
      const username = token.slice(1);
      parts.push(
        <Link
          key={key++}
          href={profileHref(username)}
          className={LINK_CLS}
          onClick={(e) => e.stopPropagation()}
        >
          {token}
        </Link>,
      );
      last = index + token.length;
    } else if (token.startsWith("#")) {
      parts.push(
        <Link
          key={key++}
          href={`/search?q=${encodeURIComponent(token)}`}
          className={LINK_CLS}
          onClick={(e) => e.stopPropagation()}
        >
          {token}
        </Link>,
      );
      last = index + token.length;
    } else {
      const [url, tail] = trimUrlPunctuation(token);
      parts.push(
        <a
          key={key++}
          href={url.startsWith("www.") ? `https://${url}` : url}
          target="_blank"
          rel="noopener noreferrer nofollow ugc"
          className={LINK_CLS}
          onClick={(e) => e.stopPropagation()}
        >
          {url}
        </a>,
      );
      if (tail) parts.push(tail);
      last = index + token.length;
    }
  }
  if (last < text.length) parts.push(text.slice(last));
  return <>{parts}</>;
}
