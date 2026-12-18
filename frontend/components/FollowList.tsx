"use client";

// Followers / following sheet (audit-7): the profile header counts
// are buttons now. The list loads from GET /users/:name/followers|
// following; loading, empty, unavailable and error-with-retry are
// distinct states -- an error never reads as "nobody here".
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { Avatar } from "./Avatar";
import { useOverlayFocus } from "../lib/use-overlay-focus";
import { SheetHandle, useDraggableSheet } from "./DraggableSheet";
import { IconX } from "./icons";
import { AiBadge } from "../lib/bot-avatar";
import { profileHref } from "../lib/profile-link";
import {
  SocialApiError,
  listFollowPeople,
  type SocialUser,
} from "../lib/social-api";

export function FollowListSheet({
  username,
  kind,
  onClose,
}: {
  username: string;
  kind: "followers" | "following";
  onClose: () => void;
}) {
  const [people, setPeople] = useState<SocialUser[] | null>(null);
  const [error, setError] = useState("");
  const [unavailable, setUnavailable] = useState(false);
  const closeRef = useRef<HTMLButtonElement>(null);
  const title = kind === "followers" ? "Followers" : "Following";

  const load = useCallback(async () => {
    setPeople(null);
    setError("");
    setUnavailable(false);
    try {
      setPeople(await listFollowPeople(username, kind));
    } catch (err) {
      if (err instanceof SocialApiError && err.code === "list_unavailable") {
        setUnavailable(true);
        setPeople([]);
      } else {
        setError(
          err instanceof SocialApiError
            ? err.message
            : "This list could not be loaded. Try again.",
        );
        setPeople([]);
      }
    }
  }, [username, kind]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- fetch on open; load() owns its loading state
    void load();
  }, [load]);

  const panelRef = useOverlayFocus(true, onClose);
  const drag = useDraggableSheet(onClose);
  useEffect(() => {
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-[90] flex items-end justify-center sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={`${title} of @${username}`}
    >
      <button
        type="button"
        aria-label="Close"
        onClick={onClose}
        className="dx-fade-in absolute inset-0 cursor-default bg-black/55"
      />
      <div ref={panelRef} tabIndex={-1} style={drag.sheetStyle} className="dx-sheet-up relative z-10 flex max-h-[82dvh] outline-none w-full max-w-[480px] flex-col overflow-hidden rounded-t-[24px] bg-white shadow-2xl dark:bg-vk-dark-card sm:rounded-[24px]">
        <SheetHandle {...drag.handleProps} className="sm:hidden" />
        <div className="flex items-center gap-2 border-b border-vk-divider px-4 py-2 dark:border-vk-dark-border">
          <h2 className="min-w-0 flex-1 truncate text-[15px] font-bold text-vk-text dark:text-vk-dark-text">
            {title}
            <span className="ml-2 font-medium text-vk-text-alt dark:text-vk-dark-muted">
              @{username}
            </span>
          </h2>
          <button
            ref={closeRef}
            type="button"
            onClick={onClose}
            aria-label={`Close ${title.toLowerCase()}`}
            className="dx-icon-btn shrink-0"
          >
            <IconX className="h-5 w-5" />
          </button>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-2">
          {people === null ? (
            <div className="animate-pulse space-y-4 px-2 py-3" aria-busy="true">
              <p className="sr-only" role="status">
                Loading {title.toLowerCase()}
              </p>
              {[0, 1, 2].map((i) => (
                <div key={i} className="flex items-center gap-3" aria-hidden="true">
                  <span className="dx-skeleton h-11 w-11 shrink-0 rounded-full" />
                  <span className="min-w-0 flex-1 space-y-2">
                    <span className="block h-3.5 w-2/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                    <span className="block h-3 w-3/5 rounded bg-vk-highlight dark:bg-vk-dark-alt" />
                  </span>
                </div>
              ))}
            </div>
          ) : error ? (
            <div className="px-4 py-10 text-center" role="alert">
              <p className="text-sm font-medium text-vk-text-alt dark:text-vk-dark-muted">
                {error}
              </p>
              <button
                type="button"
                onClick={() => void load()}
                className="dx-btn dx-btn-primary mt-4 min-h-11 px-5"
              >
                Try again
              </button>
            </div>
          ) : unavailable ? (
            <p className="px-4 py-10 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              The {title.toLowerCase()} list is not available on Dixlen
              yet. The count above is real; the names will show here
              once the list opens.
            </p>
          ) : people.length === 0 ? (
            <p className="px-4 py-10 text-center text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
              {kind === "followers"
                ? `No followers yet. When someone follows @${username}, they will show up here.`
                : `@${username} is not following anyone yet.`}
            </p>
          ) : (
            <ul>
              {people.map((person) => (
                <li key={person.username}>
                  <Link
                    href={profileHref(person.username)}
                    onClick={onClose}
                    className="flex min-h-14 items-center gap-3 rounded-xl px-2 py-2 transition-colors hover:bg-vk-highlight dark:hover:bg-vk-dark-alt"
                  >
                    <Avatar
                      username={person.username}
                      displayName={person.display_name}
                      avatarUrl={person.avatar_url}
                      isBot={person.is_bot}
                      size="sm"
                      ring={false}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="flex items-center gap-2">
                        <span className="truncate text-[15px] font-semibold text-vk-text dark:text-vk-dark-text">
                          {person.display_name || person.username}
                        </span>
                        {person.is_bot && <AiBadge />}
                      </span>
                      <span className="block truncate text-[13px] text-vk-text-alt dark:text-vk-dark-muted">
                        @{person.username}
                      </span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
