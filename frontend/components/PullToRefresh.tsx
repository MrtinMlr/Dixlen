"use client";

// Internal pull-to-refresh (Martin, 2026-12-15, Instagram pattern):
// dragging down from the very top shows the thin spinner circle
// and refreshes the content data only — the page itself never
// reloads. The browser/PWA native pull reload is disabled in
// globals.css (overscroll-behavior), so this is the only refresh
// gesture. Touch only; desktop keeps its normal scroll.
import { useEffect, useRef, useState } from "react";

const THRESHOLD = 64;
const MAX_PULL = 104;
const HOLD = 56;

export function PullToRefresh({
  onRefresh,
  children,
}: {
  onRefresh: () => Promise<void> | void;
  children: React.ReactNode;
}) {
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const startRef = useRef<{ x: number; y: number } | null>(null);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const reset = () => {
      startRef.current = null;
      pullRef.current = 0;
      setPull(0);
      setDragging(false);
    };

    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current) return;
      // A modal/sheet owns the screen (body scroll locked): the
      // feed behind it must not pull-refresh.
      if (document.body.style.overflow === "hidden") return;
      startRef.current =
        window.scrollY <= 0 && e.touches.length === 1
          ? { x: e.touches[0].clientX, y: e.touches[0].clientY }
          : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      const start = startRef.current;
      if (!start || refreshingRef.current) return;
      const dx = e.touches[0].clientX - start.x;
      const dy = e.touches[0].clientY - start.y;
      // Mostly-horizontal drag (stories row, carousel): not ours.
      if (pullRef.current === 0 && Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > 12) {
        startRef.current = null;
        return;
      }
      if (dy <= 0) {
        if (pullRef.current !== 0) {
          pullRef.current = 0;
          setPull(0);
        }
        return;
      }
      if (window.scrollY > 0) {
        reset();
        return;
      }
      // We own this gesture: stop the browser from scrolling or
      // triggering its native pull-to-reload.
      e.preventDefault();
      setDragging(true);
      // Rubber-band resistance: fast at first, easing toward the
      // cap, so the spinner settles instead of tracking 1:1.
      const next = MAX_PULL * (1 - Math.exp(-dy / 110));
      pullRef.current = next;
      setPull(next);
    };
    const onTouchEnd = () => {
      if (!startRef.current) return;
      startRef.current = null;
      setDragging(false);
      if (pullRef.current >= THRESHOLD && !refreshingRef.current) {
        refreshingRef.current = true;
        setRefreshing(true);
        pullRef.current = HOLD;
        setPull(HOLD);
        void Promise.resolve(onRefreshRef.current())
          .catch(() => {})
          .finally(() => {
            refreshingRef.current = false;
            setRefreshing(false);
            pullRef.current = 0;
            setPull(0);
          });
      } else {
        pullRef.current = 0;
        setPull(0);
      }
    };

    el.addEventListener("touchstart", onTouchStart, { passive: true });
    el.addEventListener("touchmove", onTouchMove, { passive: false });
    el.addEventListener("touchend", onTouchEnd, { passive: true });
    el.addEventListener("touchcancel", onTouchEnd, { passive: true });
    return () => {
      el.removeEventListener("touchstart", onTouchStart);
      el.removeEventListener("touchmove", onTouchMove);
      el.removeEventListener("touchend", onTouchEnd);
      el.removeEventListener("touchcancel", onTouchEnd);
    };
  }, []);

  const progress = Math.min(1, pull / THRESHOLD);
  const armed = pull >= THRESHOLD;
  return (
    <div ref={rootRef}>
      <div
        aria-hidden={!refreshing}
        role={refreshing ? "status" : undefined}
        aria-label={refreshing ? "Refreshing" : undefined}
        className="flex items-center justify-center overflow-hidden"
        style={{
          height: pull > 0 ? pull : 0,
          transition: dragging
            ? undefined
            : "height 280ms cubic-bezier(.32,.72,0,1)",
          willChange: pull > 0 ? "height" : undefined,
        }}
      >
        {(pull > 6 || refreshing) && (
          <span
            className={`block h-7 w-7 rounded-full border-2 ${
              armed || refreshing
                ? "border-vk-border border-t-vk-violet dark:border-vk-dark-border dark:border-t-vk-violet-light"
                : "border-vk-border border-t-vk-text dark:border-vk-dark-border dark:border-t-vk-dark-text"
            } ${refreshing ? "animate-spin" : ""}`}
            style={
              refreshing
                ? undefined
                : {
                    transform: `rotate(${progress * 270}deg) scale(${0.65 + progress * 0.35})`,
                    opacity: 0.3 + progress * 0.7,
                  }
            }
          />
        )}
      </div>
      {children}
    </div>
  );
}
