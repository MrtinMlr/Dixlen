"use client";

// Internal pull-to-refresh (Martin, 2026-12-15, Instagram pattern):
// dragging down from the very top shows the thin spinner circle
// and refreshes the content data only — the page itself never
// reloads. The browser/PWA native pull reload is disabled in
// globals.css (overscroll-behavior), so this is the only refresh
// gesture. Touch only; desktop keeps its normal scroll.
import { useEffect, useRef, useState } from "react";

const THRESHOLD = 72;
const MAX_PULL = 110;

export function PullToRefresh({
  onRefresh,
  children,
}: {
  onRefresh: () => Promise<void> | void;
  children: React.ReactNode;
}) {
  const [pull, setPull] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const startYRef = useRef<number | null>(null);
  const pullRef = useRef(0);
  const refreshingRef = useRef(false);
  const onRefreshRef = useRef(onRefresh);
  onRefreshRef.current = onRefresh;

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;

    const onTouchStart = (e: TouchEvent) => {
      if (refreshingRef.current) return;
      startYRef.current =
        window.scrollY <= 0 && e.touches.length === 1
          ? e.touches[0].clientY
          : null;
    };
    const onTouchMove = (e: TouchEvent) => {
      if (startYRef.current === null || refreshingRef.current) return;
      const dy = e.touches[0].clientY - startYRef.current;
      if (dy <= 0) {
        if (pullRef.current !== 0) {
          pullRef.current = 0;
          setPull(0);
        }
        return;
      }
      if (window.scrollY > 0) {
        startYRef.current = null;
        pullRef.current = 0;
        setPull(0);
        return;
      }
      // We own this gesture: stop the browser from scrolling or
      // triggering its native pull-to-reload.
      e.preventDefault();
      const next = Math.min(MAX_PULL, dy * 0.55);
      pullRef.current = next;
      setPull(next);
    };
    const onTouchEnd = () => {
      if (startYRef.current === null) return;
      startYRef.current = null;
      if (pullRef.current >= THRESHOLD && !refreshingRef.current) {
        refreshingRef.current = true;
        setRefreshing(true);
        pullRef.current = THRESHOLD;
        setPull(THRESHOLD);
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
  return (
    <div ref={rootRef}>
      <div
        aria-hidden={!refreshing}
        role={refreshing ? "status" : undefined}
        aria-label={refreshing ? "Refreshing" : undefined}
        className="flex items-center justify-center overflow-hidden"
        style={{
          height: pull > 0 ? pull : 0,
          transition:
            startYRef.current === null && !refreshing
              ? "height 220ms ease"
              : undefined,
        }}
      >
        {(pull > 6 || refreshing) && (
          <span
            className={`block h-7 w-7 rounded-full border-2 border-vk-border border-t-vk-text dark:border-vk-dark-border dark:border-t-vk-dark-text ${
              refreshing ? "animate-spin" : ""
            }`}
            style={
              refreshing
                ? undefined
                : {
                    transform: `rotate(${progress * 270}deg)`,
                    opacity: 0.35 + progress * 0.65,
                  }
            }
          />
        )}
      </div>
      {children}
    </div>
  );
}
