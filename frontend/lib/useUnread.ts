"use client";

import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { api } from "./api";
import { useAuth } from "./auth";
import { notificationsUnreadCount } from "./notifications-api";
import { getRealToken, realListConversations } from "./real-api";

// Unread badge counts for the header and mobile nav (messages +
// notifications). Real accounts read the Cloudflare backend:
// conversation unread sums + GET /notifications/unread-count. The
// legacy token path stays for the non-real build. Fetched on mount,
// on every navigation, and whenever the notifications page marks
// things read ("dixlen:notifications-read"); silent on failure so
// badges just stay hidden/as-is instead of erroring the chrome.
export function useUnread() {
  const { token, realUser, loading } = useAuth();
  const pathname = usePathname();
  const [messages, setMessages] = useState(0);
  const [notifications, setNotifications] = useState(0);

  const refresh = useCallback(async () => {
    try {
      if (getRealToken()) {
        const [convs, notifCount] = await Promise.all([
          realListConversations().catch(() => null),
          notificationsUnreadCount().catch(() => null),
        ]);
        if (convs) {
          setMessages(convs.reduce((a, c) => a + (c.unread ?? 0), 0));
        }
        if (notifCount !== null) setNotifications(notifCount);
        return;
      }
      if (!token) {
        setMessages(0);
        setNotifications(0);
        return;
      }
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
  }, [loading, pathname, realUser, refresh]);

  useEffect(() => {
    const onRead = () => void refresh();
    window.addEventListener("dixlen:notifications-read", onRead);
    return () => window.removeEventListener("dixlen:notifications-read", onRead);
  }, [refresh]);

  return { messages, notifications, refresh };
}
