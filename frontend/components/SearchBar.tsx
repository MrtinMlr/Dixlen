"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { IconIgSearch } from "./icons";

// Persistent search — lives in the top bar on every app page (the
// research's lesson: discovery starts with a search box that is
// always visible, not a buried page). Submits to /search?q=<query>;
// on the /search page itself the field pre-fills from the URL.
//
// The inner input reads useSearchParams, which needs a Suspense
// boundary on prerendered routes (Next docs: use-search-params /
// Prerendering) — the boundary lives INSIDE this component so no
// consumer ever has to wrap it.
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
          className={`flex h-10 items-center gap-2 rounded-full bg-vk-highlight px-3.5 dark:bg-vk-dark-alt ${className}`}
        >
          <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
          <span className="truncate text-sm font-medium text-vk-text-alt2 dark:text-vk-dark-muted">
            {placeholder}
          </span>
        </div>
      }
    >
      <SearchBarInner
        placeholder={placeholder}
        autoFocus={autoFocus}
        className={className}
      />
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

  // Stay in sync with the URL (back/forward, or arriving on /search
  // from elsewhere) without fighting the user while they type: the
  // param only changes on navigation, which is exactly when the field
  // should follow it.
  useEffect(() => {
    setValue(qParam);
  }, [qParam]);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const q = value.trim();
    router.push(q ? `/search?q=${encodeURIComponent(q)}` : "/search");
  };

  return (
    <form
      role="search"
      onSubmit={submit}
      className={`flex h-10 items-center gap-2 rounded-full bg-vk-highlight px-3.5 transition-colors focus-within:bg-white focus-within:ring-2 focus-within:ring-vk-violet dark:bg-vk-dark-alt dark:focus-within:bg-vk-dark-card ${className}`}
    >
      <IconIgSearch className="h-5 w-5 shrink-0 text-vk-text-alt2 dark:text-vk-dark-muted" />
      <input
        type="search"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder={placeholder}
        autoFocus={autoFocus}
        aria-label="Search Dixlen"
        className="min-w-0 flex-1 bg-transparent text-sm font-medium text-vk-text outline-none placeholder:text-vk-text-alt2 dark:text-vk-dark-text dark:placeholder:text-vk-dark-muted2 [&::-webkit-search-cancel-button]:hidden"
      />
      {value && (
        <button
          type="button"
          onClick={() => setValue("")}
          aria-label="Clear search"
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-vk-border text-xs font-bold text-vk-text-alt transition-colors hover:bg-vk-text-alt2 hover:text-white dark:bg-vk-dark-border dark:text-vk-dark-muted"
        >
          ×
        </button>
      )}
    </form>
  );
}
