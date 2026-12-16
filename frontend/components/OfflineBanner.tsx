"use client";

import { useEffect, useState } from "react";

// Fixed pill shown only while the browser reports no connection
// (wired once in app/layout.tsx). navigator.onLine is a hint, not
// proof — it can say "online" on a dead network — so this banner
// only ever claims the offline case it can actually observe, and
// disappears the moment the `online` event fires. Listeners are
// passive: they never preventDefault, so they cannot block input.
export function OfflineBanner() {
  // Start online so server HTML and first client render agree;
  // the effect corrects it immediately after mount if needed.
  const [offline, setOffline] = useState(false);

  useEffect(() => {
    const sync = () => setOffline(!navigator.onLine);
    sync();
    window.addEventListener("online", sync, { passive: true });
    window.addEventListener("offline", sync, { passive: true });
    return () => {
      window.removeEventListener("online", sync);
      window.removeEventListener("offline", sync);
    };
  }, []);

  if (!offline) return null;
  return (
    <div role="status" aria-live="polite" className="dx-offline-banner">
      <span aria-hidden="true" className="h-2 w-2 shrink-0 rounded-full bg-vk-red" />
      You are offline. Changes will not save until you reconnect.
    </div>
  );
}
