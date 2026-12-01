"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";

// Unread badge counts for the header and mobile nav. Fetched on mount
// and on every navigation; silent on failure (endpoints 404 until the
// backend ships them, or the user is signed out — badges just stay
// hidden). Exported refresh lets the messages/notifications pages bump
// the counts after marking things read.
export function useUnread() {
  const { token, loading } = useAuth();
  const pathname = usePathname();
  const [messages, setMessages] = useState(0);
  const [notifications, setNotifications] = useState(0);

  const refresh = useCallback(async () => {
    if (!token) {
      setMessages(0);
      setNotifications(0);
      return;
    }
    try {
      const [convs, notifs] = await Promise.all([
        api.conversations(token).catch(() => null),
        api.notifications(token, 1, 0).catch(() => null),
      ]);
      if (convs) {
        setMessages(
          convs.conversations.reduce((a, c) => a + (c.unread_count ?? 0), 0),
        );
      }
      if (notifs) setNotifications(notifs.unread_count ?? 0);
    } catch {
      /* badges stay as-is */
    }
  }, [token]);

  useEffect(() => {
    if (loading) return;
    void refresh();
  }, [loading, pathname, refresh]);

  return { messages, notifications, refresh };
}
