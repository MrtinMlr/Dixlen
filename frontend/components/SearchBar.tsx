"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { IconIgSearch, IconX } from "./icons";

// Persistent search in the top bar and on Discover. Submits to
// /search?q=<query>; on /search the field follows the URL. Escape
// clears the field, or leaves it when it is already empty. Submitted
// searches are remembered on this device so /search can offer them
// back as recent searches.
//
// useSearchParams needs a Suspense boundary on prerendered routes;
// it lives inside this component so callers never wrap it.

export const RECENT_SEARCHES_KEY = "dixlen-recent-searches";

export function rememberSearch(query: string) {
  const q = query.trim();
  if (!q) return;
  try {
    const raw = window.localStorage.getItem(RECENT_SEARCHES_KEY);
    const prev: string[] = raw ? (JSON.parse(raw) as string[]) : [];
    const next = [q, ...prev.filter((x) => x.toLowerCase() !== q.toLowerCase())].slice(0, 6);
    window.localStorage.setItem(RECENT_SEARCHES_KEY, JSON.stringify(next));
  } catch {
    /* recent searches are a convenience, never a blocker */
  }
}

export function SearchBar({
  placeholder = "Search Dixlen",
  autoFocus = false,
  className = "",
}: {
  placeholder?: string;
  autoFocus?: boolean;
  className?: string;
}) {
  return (
    <Suspense
      fallback={
        <div
          className={`flex h-11 items-center gap-2 rounded-full bg-vk-highlight px-4 dark:bg-vk-dark-alt ${className}`}
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <span className="truncate text-sm text-vk-text-alt2 dark:text-vk-dark-muted">
            {placeholder}
          </span>
        </div>
      }
    >
      <SearchBarInner placeholder={placeholder} autoFocus={autoFocus} className={className} />
    </Suspense>
  );
}

function SearchBarInner({
  placeholder,
  autoFocus,
  className,
}: {
  placeholder: string;
  autoFocus: boolean;
  className: string;
}) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const qParam = searchParams.get("q") ?? "";
  const [value, setValue] = useState(qParam);
  const inputRef = useRef<HTMLInputElement>(null);

  // Follow the URL on navigation (back, forward, arriving on /search)
  // without fighting the user while they type.
  useEffect(() => {
    setValue(qParam);
  }, [qParam]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    rememberSearch(q);
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  return (
    <form
      role="search"
      onSubmit={submit}
      className={`flex h-11 items-center gap-2 rounded-full bg-vk-highlight pl-4 pr-1.5 transition-colors focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card ${className}`}
    >
      <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
      <input
        ref={inputRef}
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        onKeyDown={(e) => {
          if (e.key !== "Escape") return;
          if (value) setValue("");
          else inputRef.current?.blur();
        }}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label="Search Dixlen"
        autoComplete="off"
        className="min-w-0 flex-1 bg-transparent text-[15px] text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            setValue("");
            inputRef.current?.focus();
          }}
          aria-label="Clear search"
          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-vk-text-alt transition-colors hover:bg-vk-hover hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-border dark:hover:text-vk-dark-text"
        >
          <span className="flex h-5 w-5 items-center justify-center rounded-full bg-vk-border dark:bg-vk-dark-border">
            <IconX className="h-3 w-3" />
          </span>
        </button>
      )}
    </form>
  );
}
