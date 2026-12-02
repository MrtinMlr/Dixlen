// Outline SVG icons (Dixlen style: 20x20, outline, stroke currentColor).
// No emoji is used for UI icons.

type IconProps = {
  className?: string;
};

function base(props: IconProps, children: React.ReactNode) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={props.className ?? "h-5 w-5"}
    >
      {children}
    </svg>
  );
}

export function IconGrid(p: IconProps) {
  return base(
    p,
    <>
      <rect x="3.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="3.5" width="7" height="7" rx="1.5" />
      <rect x="3.5" y="13.5" width="7" height="7" rx="1.5" />
      <rect x="13.5" y="13.5" width="7" height="7" rx="1.5" />
    </>,
  );
}

export function IconMonitor(p: IconProps) {
  return base(
    p,
    <>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M9 20h6M12 16v4" />
    </>,
  );
}

export function IconUsers(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="9" cy="8" r="3.5" />
      <path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5" />
      <path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M17.5 15.4c2 .6 3.4 2 4 4.6" />
    </>,
  );
}

export function IconUser(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="12" cy="8" r="4" />
      <path d="M4.5 20.5c1-3.8 4-5.5 7.5-5.5s6.5 1.7 7.5 5.5" />
    </>,
  );
}

export function IconMedal(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="12" cy="14.5" r="5.5" />
      <path d="M12 12.2l.9 1.8 2 .3-1.4 1.4.3 2-1.8-1-1.8 1 .3-2-1.4-1.4 2-.3z" />
      <path d="M8.5 9.5L6 3.5h5l1 3M15.5 9.5L18 3.5h-5l-1 3" />
    </>,
  );
}

export function IconSearch(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="11" cy="11" r="7" />
      <path d="M20.5 20.5L16.5 16.5" />
    </>,
  );
}

export function IconSun(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="12" cy="12" r="4.5" />
      <path d="M12 2.5v2.5M12 19v2.5M2.5 12H5M19 12h2.5M5 5l1.8 1.8M17.2 17.2L19 19M19 5l-1.8 1.8M6.8 17.2L5 19" />
    </>,
  );
}

export function IconMoon(p: IconProps) {
  return base(
    p,
    <path d="M20 13.5A8.5 8.5 0 1 1 10.5 4 6.8 6.8 0 0 0 20 13.5z" />,
  );
}

export function IconCamera(p: IconProps) {
  return base(
    p,
    <>
      <path d="M4 8h3l2-2.5h6L17 8h3a1.5 1.5 0 0 1 1.5 1.5V19a1.5 1.5 0 0 1-1.5 1.5H4A1.5 1.5 0 0 1 2.5 19V9.5A1.5 1.5 0 0 1 4 8z" />
      <circle cx="12" cy="14" r="3.5" />
    </>,
  );
}

export function IconHashtag(p: IconProps) {
  return base(
    p,
    <path d="M9.5 4L7 20M17 4l-2.5 16M4 9.5h17M3 15.5h17" />,
  );
}

export function IconDots(p: IconProps) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={p.className ?? "h-5 w-5"}
    >
      <circle cx="5" cy="12" r="1.8" />
      <circle cx="12" cy="12" r="1.8" />
      <circle cx="19" cy="12" r="1.8" />
    </svg>
  );
}

export function IconComment(p: IconProps) {
  return base(
    p,
    <path d="M21 12a8 8 0 0 1-8 8c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.8A8 8 0 1 1 21 12z" />,
  );
}

export function IconGlobe(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="12" cy="12" r="9" />
      <path d="M3 12h18M12 3c2.5 2.6 3.8 5.7 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.7-3.8-9S9.5 5.6 12 3z" />
    </>,
  );
}

export function IconLock(p: IconProps) {
  return base(
    p,
    <>
      <rect x="5" y="10.5" width="14" height="10" rx="2" />
      <path d="M8 10.5V7a4 4 0 0 1 8 0v3.5" />
    </>,
  );
}

export function IconLogout(p: IconProps) {
  return base(
    p,
    <>
      <path d="M14 4h-8v16h8M10 12h11M18 8l3 4-3 4" />
    </>,
  );
}

export function IconLogin(p: IconProps) {
  return base(
    p,
    <>
      <path d="M10 4H6a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h4M14 8l4 4-4 4M18 12H9" />
    </>,
  );
}

export function IconCheck(p: IconProps) {
  return base(p, <path d="M4.5 12.5l5 5 10-11" />);
}

export function IconX(p: IconProps) {
  return base(p, <path d="M6 6l12 12M18 6L6 18" />);
}

export function IconList(p: IconProps) {
  return base(
    p,
    <>
      <path d="M8.5 6h12M8.5 12h12M8.5 18h12" />
      <path d="M4 6h.01M4 12h.01M4 18h.01" />
    </>,
  );
}

export function IconBell(p: IconProps) {
  return base(
    p,
    <>
      <path d="M18 9.5a6 6 0 1 0-12 0c0 5-2 6-2 6h16s-2-1-2-6" />
      <path d="M10 20a2.2 2.2 0 0 0 4 0" />
    </>,
  );
}

export function IconMessage(p: IconProps) {
  return base(
    p,
    <path d="M21 12a8 8 0 0 1-8 8c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.8A8 8 0 1 1 21 12z" />,
  );
}

export function IconHome(p: IconProps) {
  return base(
    p,
    <>
      <path d="M4 11l8-7 8 7" />
      <path d="M6 9.5V20h12V9.5" />
    </>,
  );
}

export function IconPlus(p: IconProps) {
  return base(p, <path d="M12 5v14M5 12h14" />);
}

export function IconSend(p: IconProps) {
  return base(
    p,
    <>
      <path d="M21 3L10.5 13.5" />
      <path d="M21 3l-7 18-3.5-7.5L3 10z" />
    </>,
  );
}

export function IconSettings(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="12" cy="12" r="3.2" />
      <path d="M19 12a7 7 0 0 0-.14-1.4l2-1.55-2-3.46-2.36.95a7 7 0 0 0-2.42-1.4L13.7 2.6h-3.4l-.38 2.54a7 7 0 0 0-2.42 1.4l-2.36-.95-2 3.46 2 1.55A7 7 0 0 0 5 12c0 .48.05.94.14 1.4l-2 1.55 2 3.46 2.36-.95c.72.6 1.54 1.08 2.42 1.4l.38 2.54h3.4l.38-2.54a7 7 0 0 0 2.42-1.4l2.36.95 2-3.46-2-1.55c.09-.46.14-.92.14-1.4z" />
    </>,
  );
}

export function IconPen(p: IconProps) {
  return base(
    p,
    <>
      <path d="M17 3.5l3.5 3.5L8 19.5 3.5 20.5 4.5 16z" />
      <path d="M14.5 6l3.5 3.5" />
    </>,
  );
}

export function IconUserPlus(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="10" cy="8" r="4" />
      <path d="M3 20.5c1-3.8 3.8-5.5 7-5.5 1.5 0 2.9.4 4.1 1.1" />
      <path d="M18 8v6M15 11h6" />
    </>,
  );
}

export function IconUserCheck(p: IconProps) {
  return base(
    p,
    <>
      <circle cx="10" cy="8" r="4" />
      <path d="M3 20.5c1-3.8 3.8-5.5 7-5.5 1.5 0 2.9.4 4.1 1.1" />
      <path d="M15.5 12.5l2 2 3.5-4" />
    </>,
  );
}

export function IconHeart(p: IconProps) {
  return base(
    p,
    <path d="M12 20.5C7 16.5 3 13.3 3 9.3 3 6.4 5.2 4.5 7.7 4.5c1.7 0 3.3.9 4.3 2.4 1-1.5 2.6-2.4 4.3-2.4 2.5 0 4.7 1.9 4.7 4.8 0 4-4 7.2-9 11.2z" />,
  );
}

export function IconImage(p: IconProps) {
  return base(
    p,
    <>
      <rect x="3" y="4" width="18" height="16" rx="2" />
      <circle cx="9" cy="10" r="1.8" />
      <path d="M4.5 18.5l4.5-4.5 3 3 3.5-3.5 4 4" />
    </>,
  );
}

export function IconChat(p: IconProps) {
  return base(
    p,
    <>
      <path d="M21 12a8 8 0 0 1-8 8c-1.5 0-3-.4-4.2-1.1L3 20l1.1-5.8A8 8 0 1 1 21 12z" />
      <path d="M8.5 12h.01M12 12h.01M15.5 12h.01" />
    </>,
  );
}

export function IconForum(p: IconProps) {
  return base(
    p,
    <>
      <path d="M21 11.5a8.5 8.5 0 0 1-12.4 7.5L3 21l2-5.6A8.5 8.5 0 1 1 21 11.5z" />
      <path d="M8 11.5h8M8 8h5" />
    </>,
  );
}

export function IconMusic(p: IconProps) {
  return base(
    p,
    <>
      <path d="M9 18V5.5l11-2V16" />
      <circle cx="6.5" cy="18" r="2.5" />
      <circle cx="17.5" cy="16" r="2.5" />
    </>,
  );
}

export function IconCooking(p: IconProps) {
  return base(
    p,
    <>
      <path d="M4 12h16v2a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5v-2z" />
      <path d="M6 12V6a6 6 0 0 1 12 0v6M9 9.5h.01M15 9.5h.01" />
    </>,
  );
}

export function IconBook(p: IconProps) {
  return base(
    p,
    <>
      <path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z" />
      <path d="M4 20.5V5.5M20 18v3H6.5" />
    </>,
  );
}

export function IconWrench(p: IconProps) {
  return base(
    p,
    <path d="M14.5 6.5a4 4 0 0 0-5.3 5.3L3.5 17.5a2.1 2.1 0 0 0 3 3l5.7-5.7a4 4 0 0 0 5.3-5.3L14.5 12l-3-3 3-2.5z" />,
  );
}

export function IconCart(p: IconProps) {
  return base(
    p,
    <>
      <path d="M4 8h16l-1.2 11a2 2 0 0 1-2 1.8H7.2a2 2 0 0 1-2-1.8L4 8z" />
      <path d="M8.5 10V6.5a3.5 3.5 0 0 1 7 0V10" />
    </>,
  );
}

export function IconCalendar(p: IconProps) {
  return base(
    p,
    <>
      <rect x="3.5" y="5" width="17" height="16" rx="2" />
      <path d="M8 3v4M16 3v4M3.5 10h17" />
    </>,
  );
}

export function IconFilm(p: IconProps) {
  return base(
    p,
    <>
      <rect x="3" y="4.5" width="18" height="15" rx="2" />
      <path d="M7.5 4.5v15M16.5 4.5v15M3 9.5h4.5M3 14.5h4.5M16.5 9.5H21M16.5 14.5H21" />
    </>,
  );
}

export function IconEdit(p: IconProps) {
  return base(
    p,
    <>
      <path d="M4 20h4L20.5 7.5a2.1 2.1 0 0 0-3-3L5 17v3z" />
      <path d="M14.5 6.5l3 3" />
    </>,
  );
}

export function IconShare(p: IconProps) {
  return base(
    p,
    <>
      <path d="M12 15V3M8 7l4-4 4 4" />
      <path d="M5 12v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7" />
    </>,
  );
}
