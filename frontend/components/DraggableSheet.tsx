"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Draggable bottom sheet behaviour (Martin, 2026-12-18): every
 * sheet in the app can be pulled up/down by its handle with a
 * finger, Instagram/TikTok style. Dragging down past the
 * threshold (or flicking down) closes; dragging up expands
 * sheets that declare an expandable height range, snapping
 * between the two heights with a spring curve on release.
 *
 * Usage:
 *   const drag = useDraggableSheet(onClose, { expandableVh: [60, 92] });
 *   <div style={drag.sheetStyle} className="...">
 *     <SheetHandle {...drag.handleProps} />
 *     ...
 *   </div>
 *
 * On desktop (sm+) several sheets become centred dialogs with
 * Tailwind translate classes; the inline transform is withheld
 * there so it never fights those classes, and SheetHandle can
 * be hidden with `sm:hidden` by the caller.
 */
export function useDraggableSheet(
  onClose: () => void,
  options?: { expandableVh?: [number, number] },
) {
  const [offset, setOffset] = useState(0); // px dragged down
  const [extra, setExtra] = useState(0); // px expanded above base height
  const [dragging, setDragging] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const startRef = useRef<{
    y: number;
    pos: number; // extra - offset at grab time
    points: { y: number; t: number }[];
  } | null>(null);
  const closeTimerRef = useRef<number | null>(null);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 639px)");
    const update = () => setIsMobile(mq.matches);
    update();
    mq.addEventListener("change", update);
    return () => mq.removeEventListener("change", update);
  }, []);

  useEffect(
    () => () => {
      if (closeTimerRef.current) window.clearTimeout(closeTimerRef.current);
    },
    [],
  );

  const maxExtra = useCallback(() => {
    if (!options?.expandableVh || typeof window === "undefined") return 0;
    const [base, max] = options.expandableVh;
    return Math.max(0, ((max - base) / 100) * window.innerHeight);
  }, [options?.expandableVh]);

  const onPointerDown = (event: React.PointerEvent) => {
    if (!event.isPrimary || event.button > 0) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    startRef.current = {
      y: event.clientY,
      pos: extra - offset,
      points: [{ y: event.clientY, t: performance.now() }],
    };
    setDragging(true);
  };

  const onPointerMove = (event: React.PointerEvent) => {
    const start = startRef.current;
    if (!start) return;
    const dy = event.clientY - start.y;
    let pos = start.pos - dy;
    const cap = maxExtra();
    if (pos > cap) pos = cap + (pos - cap) * 0.25; // rubber-band at top
    if (pos < 0) pos = pos; // free downward travel
    setExtra(Math.max(0, Math.min(pos, cap + 80)));
    setOffset(Math.max(0, -pos));
    start.points.push({ y: event.clientY, t: performance.now() });
    if (start.points.length > 6) start.points.shift();
  };

  const finish = () => {
    const start = startRef.current;
    startRef.current = null;
    setDragging(false);
    if (!start) return;
    const pts = start.points;
    let velocity = 0; // px/ms, positive = flicking down
    if (pts.length >= 2) {
      const first = pts[0];
      const last = pts[pts.length - 1];
      const dt = last.t - first.t;
      if (dt > 0) velocity = (last.y - first.y) / dt;
    }
    if (offset > 110 || (velocity > 0.55 && offset > 28)) {
      // Slide the rest of the way out, then actually close.
      setOffset(Math.round(window.innerHeight * 0.75));
      setExtra(0);
      closeTimerRef.current = window.setTimeout(onClose, 240);
      return;
    }
    setOffset(0);
    const cap = maxExtra();
    if (cap > 0) {
      const expand = velocity < -0.4 || extra > cap / 2;
      setExtra(expand ? cap : 0);
    } else {
      setExtra(0);
    }
  };

  const spring = "cubic-bezier(.32,.72,0,1)";
  const sheetStyle: React.CSSProperties = isMobile
    ? {
        transform: `translateY(${offset}px)`,
        transition: dragging
          ? "none"
          : `transform .42s ${spring}, height .42s ${spring}`,
        ...(options?.expandableVh
          ? { height: `calc(${options.expandableVh[0]}dvh + ${extra}px)` }
          : null),
        willChange: dragging ? "transform" : undefined,
      }
    : options?.expandableVh
      ? { height: `${options.expandableVh[0]}dvh` }
      : {};

  return {
    sheetStyle,
    dragging,
    offset,
    extra,
    handleProps: {
      onPointerDown,
      onPointerMove,
      onPointerUp: finish,
      onPointerCancel: finish,
    },
  };
}

/** The grab handle every sheet shows; drag it up/down. */
export function SheetHandle(props: {
  onPointerDown: (e: React.PointerEvent) => void;
  onPointerMove: (e: React.PointerEvent) => void;
  onPointerUp: (e: React.PointerEvent) => void;
  onPointerCancel: (e: React.PointerEvent) => void;
  className?: string;
}) {
  const { className, ...handlers } = props;
  return (
    <div
      {...handlers}
      aria-hidden="true"
      className={`flex shrink-0 cursor-grab touch-none select-none justify-center pb-1.5 pt-2.5 active:cursor-grabbing ${className ?? ""}`}
    >
      <span className="h-1.5 w-12 rounded-full bg-neutral-400/70" />
    </div>
  );
}
