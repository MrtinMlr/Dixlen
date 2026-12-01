"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useAuth } from "../lib/auth";
import { IS_DEMO } from "../lib/demo";
import { normalizePathname } from "../lib/pathname";
import { useUnread } from "../lib/useUnread";
import { Avatar } from "./Avatar";
import {
  IconBell,
  IconBook,
  IconCalendar,
  IconCart,
  IconFilm,
  IconForum,
  IconHome,
  IconList,
  IconLogin,
  IconMedal,
  IconMessage,
  IconUser,
  IconUsers,
  IconUserPlus,
} from "./icons";

// Left rail (desktop): collapsed 80px icon rail below the header, expands
// to 264px with labels from the header grid trigger. The active item is a
// quiet violet surface step, not a cyan tile. Mobile: fixed bottom nav,
// 64px, five thumb-friendly items with unread badges.

function Badge({ count }: { count: number }) {
  if (count <= 0) return null;
  return (
    <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-vk-red px-1 text-[10px] font-bold leading-none text-white">
      {count > 99 ? "99+" : count}
    </span>
  );
}

function RailItem({
  href,
  label,
  active,
  expanded,
  badge,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  expanded: boolean;
  badge?: number;
  children: React.ReactNode;
}) {
  const cls = active
    ? "bg-vk-violet/10 text-vk-violet dark:bg-vk-violet/20 dark:text-vk-cyan-light"
    : "text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt dark:hover:text-vk-dark-text";
  if (expanded) {
    return (
      <Link
        href={href}
        aria-current={active ? "page" : undefined}
        className={`relative flex items-center gap-3 rounded-[10px] px-3 py-2.5 text-sm font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${cls}`}
      >
        <span className="relative flex h-6 w-6 items-center justify-center">
          {children}
          {badge ? <Badge count={badge} /> : null}
        </span>
        {label}
        {badge ? (
          <span className="ml-auto rounded-full bg-vk-red px-2 py-0.5 text-[11px] font-bold text-white">
            {badge > 99 ? "99+" : badge}
          </span>
        ) : null}
      </Link>
    );
  }
  return (
    <Link
      href={href}
      title={label}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      aria-current={active ? "page" : undefined}
      className={`relative flex h-12 w-12 items-center justify-center rounded-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${cls}`}
    >
      {children}
      {badge ? <Badge count={badge} /> : null}
    </Link>
  );
}

export function SideRail({ expanded }: { expanded: boolean }) {
  const { user, loading } = useAuth();
  const pathname = normalizePathname(usePathname());
  const { messages, notifications } = useUnread();

  const isActive = (href: string) =>
    href === "/"
      ? pathname === "/"
      : pathname === href || pathname.startsWith(`${href}/`);

  const items = [
    {
      href: "/",
      label: "Feed",
      icon: <IconHome className="h-5 w-5" />,
    },
    {
      href: "/groups",
      label: "Groups",
      icon: <IconUsers className="h-5 w-5" />,
    },
    {
      href: "/members",
      label: "Members",
      icon: <IconUserPlus className="h-5 w-5" />,
    },
    {
      href: "/friends",
      label: "Friends",
      icon: <IconUser className="h-5 w-5" />,
    },
    {
      href: "/messages",
      label: "Messages",
      icon: <IconMessage className="h-5 w-5" />,
      badge: messages,
    },
    {
      href: "/notifications",
      label: "Notifications",
      icon: <IconBell className="h-5 w-5" />,
      badge: notifications,
    },
    {
      href: "/forums",
      label: "Forums",
      icon: <IconForum className="h-5 w-5" />,
    },
    // Demo-only sections (marketplace, gamification, events, blog,
    // streams) — the real app has no backend for these yet, so they stay
    // out of the nav until they launch. In the static demo they are the
    // whole point, so they show here.
    ...(IS_DEMO
      ? [
          {
            href: "/marketplace",
            label: "Marketplace",
            icon: <IconCart className="h-5 w-5" />,
          },
          {
            href: "/badges",
            label: "Badges",
            icon: <IconMedal className="h-5 w-5" />,
          },
          {
            href: "/quests",
            label: "Quests",
            icon: <IconList className="h-5 w-5" />,
          },
          {
            href: "/events",
            label: "Events",
            icon: <IconCalendar className="h-5 w-5" />,
          },
          {
            href: "/streams",
            label: "Streams",
            icon: <IconFilm className="h-5 w-5" />,
          },
          {
            href: "/blog",
            label: "Blog",
            icon: <IconBook className="h-5 w-5" />,
          },
        ]
      : []),
  ];

  return (
    <>
      {/* Desktop rail */}
      <aside
        className={`fixed bottom-0 left-0 top-16 z-40 hidden flex-col border-r border-vk-divider bg-white transition-[width] duration-200 dark:border-vk-dark-border dark:bg-vk-dark-card lg:flex ${
          expanded ? "w-[264px] px-4 py-5" : "w-20 items-center py-4"
        }`}
      >
        <div className={expanded ? "mb-4 flex items-center gap-3 px-1" : "mb-4"}>
          {loading ? (
            <span className="block h-11 w-10 animate-pulse rounded-[10px] bg-vk-highlight dark:bg-vk-dark-alt" />
          ) : user ? (
            <Link href={`/u/${user.username}`} aria-label="My profile" className="block">
              <Avatar
                username={user.username}
                displayName={user.display_name}
                avatarUrl={user.avatar_url}
                size="md"
              />
            </Link>
          ) : (
            <Link
              href="/login"
              title="Sign in"
              aria-label="Sign in"
              className="flex h-12 w-12 items-center justify-center rounded-[10px] text-vk-text-alt2 hover:bg-vk-highlight hover:text-vk-text dark:text-vk-dark-muted dark:hover:bg-vk-dark-alt"
            >
              <IconLogin className="h-5 w-5" />
            </Link>
          )}
          {expanded && user && (
            <span className="min-w-0">
              <span className="block truncate text-sm font-semibold text-vk-text dark:text-vk-dark-text">
                {user.display_name ?? user.username}
              </span>
              <span className="block text-xs font-medium text-vk-text-alt">
                {user.points} points
              </span>
            </span>
          )}
        </div>

        <nav
          className={`flex flex-col gap-1 ${expanded ? "w-full" : ""}`}
          aria-label="Sections"
        >
          {items.map((item) => (
            <RailItem
              key={item.href}
              href={item.href}
              label={item.label}
              active={isActive(item.href)}
              expanded={expanded}
              badge={item.badge}
            >
              {item.icon}
            </RailItem>
          ))}
        </nav>
      </aside>

      {/* Mobile bottom nav — a floating bar: rounded 16px, hairline
          border, soft neutral shadow, safe-area padding. Active item is
          cyan text with a small cyan indicator dot, not a filled pill. */}
      <nav
        className="fixed inset-x-3 bottom-3 z-40 flex min-h-16 items-stretch justify-around rounded-2xl border border-vk-divider bg-white pb-[env(safe-area-inset-bottom)] shadow-vk-over dark:border-vk-dark-border dark:bg-vk-dark-card lg:hidden"
        aria-label="Sections"
      >
        <BottomItem
          href="/"
          label="Feed"
          active={pathname === "/"}
        >
          <IconHome className="h-5 w-5" />
        </BottomItem>
        <BottomItem
          href="/groups"
          label="Groups"
          active={isActive("/groups")}
        >
          <IconUsers className="h-5 w-5" />
        </BottomItem>
        <BottomItem
          href="/messages"
          label="Messages"
          active={isActive("/messages")}
          badge={messages}
        >
          <IconMessage className="h-5 w-5" />
        </BottomItem>
        <BottomItem
          href="/notifications"
          label="Notifications"
          active={isActive("/notifications")}
          badge={notifications}
        >
          <IconBell className="h-5 w-5" />
        </BottomItem>
        {user ? (
          <BottomItem
            href={`/u/${user.username}`}
            label="Profile"
            active={pathname === `/u/${user.username}`}
          >
            <IconUser className="h-5 w-5" />
          </BottomItem>
        ) : (
          <BottomItem href="/login" label="Sign in" active={pathname === "/login"}>
            <IconLogin className="h-5 w-5" />
          </BottomItem>
        )}
      </nav>
    </>
  );
}

function BottomItem({
  href,
  label,
  active,
  badge,
  children,
}: {
  href: string;
  label: string;
  active: boolean;
  badge?: number;
  children: React.ReactNode;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? "page" : undefined}
      aria-label={badge ? `${label}, ${badge} unread` : label}
      className={`relative flex min-w-[64px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[11px] font-semibold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-vk-cyan ${
        active
          ? "text-vk-cyan-dark dark:text-vk-cyan-light"
          : "text-vk-text-alt2 dark:text-vk-dark-muted"
      }`}
    >
      <span className="relative flex h-6 w-6 items-center justify-center">
        {children}
        {badge ? <Badge count={badge} /> : null}
      </span>
      {label}
      <span
        aria-hidden="true"
        className={`h-1 w-1 rounded-full ${
          active ? "bg-vk-cyan" : "bg-transparent"
        }`}
      />
    </Link>
  );
}
