// Dixlen icon family contract (2026-12-11, icon-design skill):
// - Canvas 24x24, live area roughly 3..21 on both axes. Round and
//   diagonal glyphs may use the full live area; dense glyphs simplify
//   detail so counters stay open at 16px.
// - General UI stroke 1.8 with round caps/joins. Beside Inter 14-15px
//   semibold text at 20px display size this renders near the text stem
//   weight, so icons neither shout nor disappear.
// - Instagram variant (nav, Reels, Explore) stroke 2.0: those glyphs
//   render at 24-32px over media and need the heavier optical mass
//   Martin asked to match. Same canvas, bounds and terminals.
// - Corner radii 2-4.5, matching the surface radii. Filled variants
//   mean active/selected only and keep the outline silhouette bounds.
// - currentColor only, so every glyph works on light and dark.
//   Exceptions: the verified tick keeps its brand blue disc with a
//   white check, and filled Reels uses a transparent play cutout
//   (even-odd) instead of a painted triangle, so it reads on any pill.
// - Dots are filled circles; play triangles are filled. No emoji.

type IconProps = {
  className?: string;
};

function base(props: IconProps, children: React.ReactNode) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className={props.className ?? "h-5 w-5"}>
      {children}
    </svg>
  );
}

function fillBase(props: IconProps, children: React.ReactNode) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"
      className={props.className ?? "h-5 w-5"}>
      {children}
    </svg>
  );
}

function Dot({ cx, cy, r = 1.15 }: { cx: number; cy: number; r?: number }) {
  return <circle cx={cx} cy={cy} r={r} fill="currentColor" stroke="none" />;
}

// --- Outline family (stroke 1.9, soft radii) ---------------------------------------

export function IconUserPlus(p: IconProps) {
  return base(p, <><circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.8-3.6 3.4-5.5 6.5-5.5 1.4 0 2.7.4 3.8 1.1"/><path d="M18 8v6M15 11h6"/></>);
}

export function IconCrown(p: IconProps) {
  return base(p, <><path d="M3.5 8 8 11l4-6 4 6 4.5-3-1.6 9H5.1L3.5 8z"/><path d="M5.5 20.5h13"/></>);
}

export function IconAlert(p: IconProps) {
  return base(p, <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v5"/><Dot cx={12} cy={16.4}/></>);
}

export function IconMedal(p: IconProps) {
  return base(p, <><path d="M8 3 5.6 9.2M16 3l2.4 6.2"/><circle cx="12" cy="15" r="5"/><Dot cx={12} cy={15} r={1.5}/></>);
}

export function IconBigView(p: IconProps) {
  return base(p, <><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M12 3.5v17M3.5 12h17"/></>);
}

export function IconBook(p: IconProps) {
  return base(p, <><rect x="5" y="3.5" width="14" height="17" rx="3"/><path d="M8.5 3.5v17M11.5 8h5M11.5 12h5"/></>);
}

export function IconCamera(p: IconProps) {
  return base(p, <><path d="M8.6 7.2 9.8 4.8h4.4l1.2 2.4"/><rect x="3" y="7.2" width="18" height="12.6" rx="3.4"/><circle cx="12" cy="13.5" r="3.1"/><Dot cx={17.7} cy={10.3} r={1}/></>);
}

export function IconComment(p: IconProps) {
  return base(p, <><path d="M4 6a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2h-8l-5 4v-4H6a2 2 0 0 1-2-2V6z"/><path d="M8 8.5h8M8 12h5"/></>);
}

export function IconAlbumPlus(p: IconProps) {
  return base(p, <><path d="M7 3.5h11a2.5 2.5 0 0 1 2.5 2.5v11"/><rect x="3.5" y="7" width="13" height="13.5" rx="3"/><path d="M5.5 17.5 9 14l2.5 2.5 2-2 1.5 1.5"/><path d="M18 15v5M15.5 17.5h5"/></>);
}

export function IconCredits(p: IconProps) {
  return base(p, <><path d="M7 4h10l3.5 5L12 20 3.5 9 7 4z"/><path d="M3.5 9h17M8.5 4 12 9l3.5-5"/></>);
}

export function IconDelete(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.5"/><path d="m9 9 6 6m0-6-6 6"/></>);
}

export function IconError(p: IconProps) {
  return base(p, <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m9 9 6 6m0-6-6 6"/></>);
}

export function IconHeart(p: IconProps) {
  return base(p, <><path d="M12 20.5C6.5 16.8 3.2 13.5 3.2 9.9 3.2 7.2 5.2 5 7.8 5c1.7 0 3.2.9 4.2 2.3C13 5.9 14.5 5 16.2 5c2.6 0 4.6 2.2 4.6 4.9 0 3.6-3.3 6.9-8.8 10.6z"/></>);
}

export function IconFriends(p: IconProps) {
  return base(p, <><circle cx="9" cy="8.5" r="3.2"/><path d="M3.5 20c.7-3.4 2.8-5 5.5-5s4.8 1.6 5.5 5"/><path d="M15.8 5.6a3.2 3.2 0 0 1 0 5.8M16.8 15.3c2 .6 3.3 2.1 3.7 4.7"/></>);
}

export function IconGIF(p: IconProps) {
  return base(p, <><rect x="3" y="5" width="18" height="14" rx="3"/><text x="12" y="15.2" textAnchor="middle" fontSize="6.5" fontWeight="700" fill="currentColor" stroke="none" fontFamily="Inter, sans-serif">GIF</text></>);
}

export function IconGallery(p: IconProps) {
  return base(p, <><path d="M7 3.5h11a2.5 2.5 0 0 1 2.5 2.5v11"/><rect x="3.5" y="7" width="13.5" height="13.5" rx="3"/><circle cx="8" cy="11" r="1.3"/><path d="m5 18 3.5-3.5 2.5 2.5 2-2 2.5 3"/></>);
}

export function IconUsers(p: IconProps) {
  return base(p, <><circle cx="12" cy="8" r="3.4"/><path d="M5.5 20c.8-3.6 3.4-5.4 6.5-5.4s5.7 1.8 6.5 5.4"/><path d="M6.2 5.4A3.4 3.4 0 0 0 6.2 11M17.8 5.4a3.4 3.4 0 0 1 0 5.6"/></>);
}

export function IconHeadphones(p: IconProps) {
  return base(p, <><path d="M4 15v-3a8 8 0 0 1 16 0v3"/><rect x="3" y="14" width="4" height="6.5" rx="3"/><rect x="17" y="14" width="4" height="6.5" rx="3"/></>);
}

export function IconInfo(p: IconProps) {
  return base(p, <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 11v5"/><Dot cx={12} cy={8}/></>);
}

export function IconJoinGroup(p: IconProps) {
  return base(p, <><circle cx="10" cy="8" r="3.4"/><path d="M3.5 20c.8-3.6 3.4-5.4 6.5-5.4 1.5 0 2.9.4 4 1.2"/><path d="M18 14.5v6M15 17.5h6"/></>);
}

export function IconKickBan(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.5"/><path d="M6 6l12 12"/></>);
}

export function IconLeaveGroup(p: IconProps) {
  return base(p, <><circle cx="10" cy="8" r="3.4"/><path d="M3.5 20c.8-3.6 3.4-5.4 6.5-5.4 1.5 0 2.9.4 4 1.2"/><path d="M15 17.5h6"/></>);
}

export function IconLink(p: IconProps) {
  return base(p, <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5"/></>);
}

export function IconListView(p: IconProps) {
  return base(p, <><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9 3.5v17M9 9h11.5M9 15h11.5"/></>);
}

export function IconLogin(p: IconProps) {
  return base(p, <><path d="M14 4h5a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2h-5"/><path d="m10 8 4 4-4 4M14 12H3.5"/></>);
}

export function IconManageGroup(p: IconProps) {
  return base(p, <><path d="M4 7h4M13 7h7M4 12h9M18 12h2M4 17h2M11 17h9"/><circle cx="10.5" cy="7" r="2"/><circle cx="15.5" cy="12" r="2"/><circle cx="8.5" cy="17" r="2"/></>);
}

export function IconMembers(p: IconProps) {
  return base(p, <><circle cx="12" cy="8" r="3.6"/><path d="M5 20.5c.9-3.9 3.7-5.8 7-5.8s6.1 1.9 7 5.8"/></>);
}

export function IconMessage(p: IconProps) {
  return base(p, <><path d="M8 4h9a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3h-5l-4 3.5V16H8a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z"/><path d="M8.5 8.5h7M8.5 12h4.5"/></>);
}

export function IconModShield(p: IconProps) {
  return base(p, <><path d="M12 3.5 5 6v5.5c0 4.4 2.9 7.4 7 9 4.1-1.6 7-4.6 7-9V6l-7-2.5z"/><path d="m9 11.8 2.2 2.2 4-4.4"/></>);
}

export function IconHome(p: IconProps) {
  return base(p, <><path d="M4.6 10.8 12 4.2l7.4 6.6"/><path d="M6.4 9.4V19a1.6 1.6 0 0 0 1.6 1.6h2.6v-5.4h2.8v5.4H16A1.6 1.6 0 0 0 17.6 19V9.4"/></>);
}

export function IconBell(p: IconProps) {
  return base(p, <><path d="M6.2 16.8v-5.1a5.8 5.8 0 0 1 11.6 0v5.1l1.4 2.7H4.8l1.4-2.7z"/><path d="M10.2 20.6a2 2 0 0 0 3.6 0"/></>);
}

export function IconPhotos(p: IconProps) {
  return base(p, <><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="8.5" cy="9.5" r="1.5"/><path d="m5 17.5 4-4 3 3 3-3 4 4"/></>);
}

export function IconPin(p: IconProps) {
  return base(p, <><path d="M12 20.5S5.5 15.6 5.5 10a6.5 6.5 0 0 1 13 0c0 5.6-6.5 10.5-6.5 10.5z"/><circle cx="12" cy="10" r="2.4"/></>);
}

export function IconPinned(p: IconProps) {
  return base(p, <><path d="M6.5 3.5h11V20.5L12 16.3l-5.5 4.2V3.5z"/></>);
}

export function IconThumbtack(p: IconProps) {
  return base(
    p,
    <>
      <path d="M9 4h6l-.8 5.2 3.3 3.3H6.5l3.3-3.3L9 4z" />
      <path d="M12 12.5V21" />
    </>,
  );
}

export function IconPoll(p: IconProps) {
  return base(p, <><path d="M5.5 20V11M12 20V4.5M18.5 20v-7"/><path d="M3.5 20.5h17"/></>);
}

export function IconLock(p: IconProps) {
  return base(p, <><rect x="5" y="10.5" width="14" height="9.8" rx="3"/><path d="M8.2 10.5V8.2a3.8 3.8 0 0 1 7.6 0v2.3"/><Dot cx={12} cy={14.6} r={1.2}/></>);
}

export function IconUser(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="10" r="2.6"/><path d="M6.9 18.1c1-2.3 2.8-3.5 5.1-3.5s4.1 1.2 5.1 3.5"/></>);
}

export function IconGlobe(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c2.4 2.3 3.6 5.2 3.6 8.5s-1.2 6.2-3.6 8.5c-2.4-2.3-3.6-5.2-3.6-8.5s1.2-6.2 3.6-8.5z"/></>);
}

export function IconList(p: IconProps) {
  return base(p, <><path d="m12 3.8 2.5 5.2 5.7.8-4.1 4 1 5.7-5.1-2.7-5.1 2.7 1-5.7-4.1-4 5.7-.8L12 3.8z"/></>);
}

export function IconRank(p: IconProps) {
  return base(p, <><path d="m12 3.5 8.5 4.3L12 12.1 3.5 7.8 12 3.5z"/><path d="m3.8 12.3 8.2 4.1 8.2-4.1M3.8 16.3l8.2 4.1 8.2-4.1"/></>);
}

export function IconRemoveFriend(p: IconProps) {
  return base(p, <><circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.8-3.6 3.4-5.5 6.5-5.5 1.4 0 2.7.4 3.8 1.1"/><path d="M15 11h6"/></>);
}

export function IconRemoveUser(p: IconProps) {
  return base(p, <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8.5 8.5 7 7m0-7-7 7"/></>);
}

export function IconReturn(p: IconProps) {
  return base(p, <><path d="M8.5 5.5 4 10l4.5 4.5"/><path d="M4 10h8.5a5.5 5.5 0 0 1 0 11h-2.5"/></>);
}

export function IconSearch(p: IconProps) {
  return base(p, <><circle cx="10.8" cy="10.8" r="6.3"/><path d="m15.5 15.5 4.9 4.9"/></>);
}

export function IconMute(p: IconProps) {
  return base(p, <><path d="M4 9.5v5h3.5L12 19V5L7.5 9.5H4z" fill="currentColor" stroke="none"/><path d="m15.5 9.5 5 5m0-5-5 5"/></>);
}

export function IconSendInvites(p: IconProps) {
  return base(p, <><rect x="3" y="5.5" width="17" height="13" rx="3"/><path d="m3.5 7 8 6 8-6"/><path d="M18.5 15.5v5M16 18h5"/></>);
}

export function IconSend(p: IconProps) {
  return base(p, <><path d="M20.6 3.8 3.9 10.3c-.6.25-.55 1.1.1 1.3l6.4 2 2 6.4c.2.65 1.05.7 1.3.1l6.9-16.3z"/><path d="M20.6 3.8 10.4 13.6"/></>);
}

export function IconSettings(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="3.1"/><path d="M19.4 15a1.7 1.7 0 0 0 .34 1.87l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06A1.7 1.7 0 0 0 15 19.4a1.7 1.7 0 0 0-1 1.55V21a2 2 0 1 1-4 0v-.09A1.7 1.7 0 0 0 9 19.4a1.7 1.7 0 0 0-1.87.34l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06A1.7 1.7 0 0 0 4.6 15a1.7 1.7 0 0 0-1.55-1H3a2 2 0 1 1 0-4h.09A1.7 1.7 0 0 0 4.6 9a1.7 1.7 0 0 0-.34-1.87l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06A1.7 1.7 0 0 0 9 4.6a1.7 1.7 0 0 0 1-1.55V3a2 2 0 1 1 4 0v.09c.24.72.87 1.25 1.6 1.51.62.22 1.32.1 1.87-.34l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06c-.44.55-.56 1.25-.34 1.87.26.73.79 1.36 1.51 1.6H21a2 2 0 1 1 0 4h-.09c-.72.24-1.25.87-1.51 1.6z"/></>);
}

export function IconShare(p: IconProps) {
  return base(p, <><circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="m8.4 10.8 6.7-4M8.4 13.2l6.7 4"/></>);
}

export function IconSmallView(p: IconProps) {
  return base(p, <><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M9.2 3.5v17M14.8 3.5v17M3.5 9.2h17M3.5 14.8h17"/></>);
}

export function IconSuccess(p: IconProps) {
  return base(p, <><rect x="4" y="4" width="16" height="16" rx="3"/><path d="m8 12.5 2.8 2.8L16.5 9"/></>);
}

export function IconThumbsUp(p: IconProps) {
  return base(p, <><path d="M7 11.5h3.2l1.6-6.2c1.9.2 3.2 1.6 3.2 3.4l-.4 2.8h4.9c1 0 1.7.9 1.5 1.9l-1.1 5.4a2 2 0 0 1-2 1.7H7"/><path d="M3.5 11.5H7v9H3.5z"/></>);
}

export function IconTimeline(p: IconProps) {
  return base(p, <><path d="M6 3.5v17"/><Dot cx={6} cy={7} r={1.6}/><Dot cx={6} cy={12} r={1.6}/><Dot cx={6} cy={17} r={1.6}/><path d="M10.5 7H20M10.5 12h7M10.5 17H20"/></>);
}

export function IconGrid(p: IconProps) {
  return base(p, <><rect x="3.5" y="3.5" width="7" height="7" rx="2.4"/><rect x="13.5" y="3.5" width="7" height="7" rx="2.4"/><rect x="3.5" y="13.5" width="7" height="7" rx="2.4"/><rect x="13.5" y="13.5" width="7" height="7" rx="2.4"/></>);
}

export function IconTrophy(p: IconProps) {
  return base(p, <><path d="M7 4h10v5a5 5 0 0 1-10 0V4z"/><path d="M7 5.5H5.2a2.4 2.4 0 0 0 2.5 3.9M17 5.5h1.8a2.4 2.4 0 0 1-2.5 3.9"/><path d="M12 14v3.5M8.5 20.5h7M10 17.5h4l.7 3H9.3l.7-3z"/></>);
}

export function IconFilm(p: IconProps) {
  return base(p, <><rect x="4" y="3.5" width="16" height="17" rx="3"/><path d="M8 3.5v17M16 3.5v17M4 8h4M4 16h4M16 8h4M16 16h4"/></>);
}

export function IconVerified(p: IconProps) {
  // X-style verified seal (Martin, 2026-12-18): scalloped blue
  // badge, not a plain disc, with a compact white check.
  return (
    <svg viewBox="0 0 24 24" aria-hidden="true" className={p.className ?? "h-5 w-5"}>
      <path fill="#1D9BF0" d="M12 1.8l2.5 2 3.1-.6 1.2 3 3 1.2-.6 3.1 2 2.5-2 2.5.6 3.1-3 1.2-1.2 3-3.1-.6-2.5 2-2.5-2-3.1.6-1.2-3-3-1.2.6-3.1-2-2.5 2-2.5-.6-3.1 3-1.2 1.2-3 3.1.6z" />
      <path d="m8.4 12.3 2.4 2.4 4.8-5.4" stroke="#fff" strokeWidth="2"
        fill="none" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

// X-style mobile nav glyphs (Martin, 2026-12-18): heavy silhouettes
// when active, bold outlines otherwise, like the X bottom bar.
export function IconXHome(p: IconProps & { filled?: boolean }) {
  // X-style minimal house: one roof line, two walls, small door notch.
  if (p.filled) return fillBase(p, <path fillRule="evenodd" d="M12 3.6 4.2 10.4c-.32.28-.35.76-.07 1.08.28.32.76.35 1.08.07l.79-.7V20.2c0 .66.54 1.2 1.2 1.2h9.6c.66 0 1.2-.54 1.2-1.2v-9.43l.79.7c.32.28.8.25 1.08-.07.28-.32.25-.8-.07-1.08L12 3.6zM10.4 21.4v-5.2c0-.44.36-.8.8-.8h1.6c.44 0 .8.36.8.8v5.2h-3.2z" />);
  return (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={p.className ?? "h-6 w-6"}><path d="M4 10.6 12 3.8l8 6.8" /><path d="M6 9.2v10.6c0 .66.54 1.2 1.2 1.2h3.2v-5.2c0-.44.36-.8.8-.8h1.6c.44 0 .8.36.8.8V21h3.2c.66 0 1.2-.54 1.2-1.2V9.2" /></svg>);
}
export function IconXSearch(p: IconProps & { filled?: boolean }) {
  return (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={p.filled ? 3 : 2.5} strokeLinecap="round" aria-hidden="true" className={p.className ?? "h-6 w-6"}><circle cx="10.8" cy="10.8" r="6.6" /><path d="m15.8 15.8 5 5" /></svg>);
}
export function IconXChat(p: IconProps & { filled?: boolean }) {
  if (p.filled) return fillBase(p, <path d="M12 3.4c5.2 0 9.4 3.9 9.4 8.7s-4.2 8.7-9.4 8.7c-1.1 0-2.2-.18-3.2-.5L3.4 21.6l1.15-4.1C3.35 15.9 2.6 14.1 2.6 12.1 2.6 7.3 6.8 3.4 12 3.4z" />);
  return (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.2} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={p.className ?? "h-6 w-6"}><path d="M21.4 12.1c0 4.8-4.2 8.7-9.4 8.7-1.1 0-2.2-.18-3.2-.5l-5.4 1.4 1.15-4.1c-1.2-1.6-1.95-3.4-1.95-5.4 0-4.8 4.2-8.7 9.4-8.7s9.4 3.9 9.4 8.7z" /></svg>);
}
export function IconXBell(p: IconProps & { filled?: boolean }) {
  if (p.filled) return fillBase(p, <><path d="M12 22a2.6 2.6 0 0 0 2.6-2.6H9.4A2.6 2.6 0 0 0 12 22z" /><path d="M18.6 16.6v-5.2c0-3.5-1.9-6.3-5.1-7.1V3.6a1.5 1.5 0 1 0-3 0v.7c-3.2.8-5.1 3.6-5.1 7.1v5.2l-1.7 2.6c-.35.55.05 1.2.7 1.2h13c.65 0 1.05-.65.7-1.2l-1.6-2.6z" /></>);
  return (<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={2.1} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className={p.className ?? "h-6 w-6"}><path d="M6 16.8v-5.4a6 6 0 0 1 12 0v5.4l1.5 2.7H4.5L6 16.8z" /><path d="M10 21a2.2 2.2 0 0 0 4 0" /></svg>);
}

export function IconFlame(p: IconProps) {
  return fillBase(p, <><path d="M12 21.5c-4.7 0-7.5-3.3-7.5-7.4 0-3.2 2.1-5.9 4-8.1.6-.7 1.3-1.7 1.5-2.9.9 1.2 1.3 2.5 1.4 3.7.5-1 1.5-2 2.5-2.3-.2 1.6.3 3.1 1.3 4.2 1.8 2 3.3 4.1 3.3 6.8 0 4.1-2.8 6-6.5 6z"/></>);
}

export function IconMonitor(p: IconProps) {
  return base(p, <><rect x="3.5" y="4.5" width="17" height="11.5" rx="3"/><path d="M9 20.5h6M12 16v4.5"/></>);
}

export function IconSun(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="4.2"/><path d="M12 3v2.2M12 18.8V21M3 12h2.2M18.8 12H21M5.6 5.6l1.6 1.6M16.8 16.8l1.6 1.6M18.4 5.6l-1.6 1.6M7.2 16.8l-1.6 1.6"/></>);
}

export function IconMoon(p: IconProps) {
  return base(p, <><path d="M20 14A8.6 8.6 0 1 1 10 4a6.9 6.9 0 0 0 10 10z"/></>);
}

export function IconHashtag(p: IconProps) {
  return base(p, <><path d="M9.8 4 7.4 20M16.6 4l-2.4 16M4.5 9.3h15.5M4 14.7h15.5"/></>);
}

export function IconDots(p: IconProps) {
  return fillBase(p, <><circle cx="5" cy="12" r="1.6"/><circle cx="12" cy="12" r="1.6"/><circle cx="19" cy="12" r="1.6"/></>);
}

export function IconLogout(p: IconProps) {
  return base(p, <><path d="M10 4H5a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h5"/><path d="m14 8 4 4-4 4M18 12H8"/></>);
}

export function IconCheck(p: IconProps) {
  return base(p, <><path d="m4.5 12.5 5 5 10-11"/></>);
}

export function IconX(p: IconProps) {
  return base(p, <><path d="M6 6l12 12M18 6 6 18"/></>);
}

export function IconPlus(p: IconProps) {
  return base(p, <><path d="M12 5v14M5 12h14"/></>);
}

export function IconImage(p: IconProps) {
  return base(p, <><rect x="3.5" y="4.5" width="17" height="15" rx="3"/><circle cx="8.8" cy="9.8" r="1.5"/><path d="m5 17.5 4.2-4.2 3 3 3.3-3.3 3.5 3.5"/></>);
}

export function IconChat(p: IconProps) {
  return base(p, <><path d="M20.3 11.8a8.3 8.3 0 0 1-12.2 7.4L3.7 20.3l1.1-4.3A8.3 8.3 0 1 1 20.3 11.8z"/><Dot cx={8.5} cy={11.8} r={1.05}/><Dot cx={12} cy={11.8} r={1.05}/><Dot cx={15.5} cy={11.8} r={1.05}/></>);
}

export function IconForum(p: IconProps) {
  return base(p, <><path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1.2-4.4A8.5 8.5 0 1 1 20.5 11.5z"/><path d="M8 9.5h8M8 13h5"/></>);
}

export function IconMusic(p: IconProps) {
  return base(p, <><path d="M9.5 18V6l10-2v11.5"/><circle cx="6.8" cy="18" r="2.7"/><circle cx="16.8" cy="15.5" r="2.7"/></>);
}

export function IconCooking(p: IconProps) {
  return base(p, <><path d="M4 12.5h16v1.8a5.2 5.2 0 0 1-5.2 5.2H9.2A5.2 5.2 0 0 1 4 14.3v-1.8z"/><path d="M6 12.5V7a6 6 0 0 1 12 0v5.5"/><Dot cx={9.2} cy={9.6} r={1}/><Dot cx={14.8} cy={9.6} r={1}/></>);
}

export function IconWrench(p: IconProps) {
  return base(p, <><path d="M14.8 6.2a4.2 4.2 0 0 0-5.5 5.5L3.7 17.3a2.1 2.1 0 0 0 3 3l5.6-5.6a4.2 4.2 0 0 0 5.5-5.5L14.6 12l-2.8-2.8 3-3z"/></>);
}

export function IconCart(p: IconProps) {
  return base(p, <><path d="M4.5 8h15l-1.1 10.7a2 2 0 0 1-2 1.8H7.6a2 2 0 0 1-2-1.8L4.5 8z"/><path d="M8.5 10.5V6.8a3.5 3.5 0 0 1 7 0v3.7"/></>);
}

export function IconCalendar(p: IconProps) {
  return base(p, <><rect x="3.5" y="5" width="17" height="15.5" rx="3"/><path d="M8 3v4M16 3v4M3.5 10h17"/></>);
}

export function IconPen(p: IconProps) {
  return base(p, <><path d="m16.8 4.2 3 3L8.5 18.5 4 20l1.5-4.5L16.8 4.2z"/><path d="m14.3 6.7 3 3"/></>);
}

export function IconEdit(p: IconProps) {
  return base(p, <><path d="M4.5 19.5h4L20 8a2.1 2.1 0 0 0-3-3L5.5 16.5v3z"/><path d="m14.5 6.5 3 3"/></>);
}

export function IconUserCheck(p: IconProps) {
  return base(p, <><circle cx="10" cy="8" r="3.6"/><path d="M3.5 20.5c.9-3.9 3.5-5.8 6.5-5.8 1.4 0 2.7.4 3.8 1.1"/><path d="m15.3 13.3 2 2 3.4-4"/></>);
}


// --- Nav / media variant (same stroke, filled = active) ----------------------

function igBase(p: IconProps, children: React.ReactNode) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.9}
      strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
      className={p.className ?? "h-6 w-6"}>
      {children}
    </svg>
  );
}

function igFill(p: IconProps, children: React.ReactNode) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"
      className={p.className ?? "h-6 w-6"}>
      {children}
    </svg>
  );
}

export function IconIgHome(p: IconProps & { filled?: boolean }) {
  if (p.filled) {
    return igFill(p, <path d="M12 3 3.4 10.4c-.35.3-.4.85-.1 1.2.3.35.85.4 1.2.1L5.5 10.8V20a1 1 0 0 0 1 1h3.7v-6h3.6v6h3.7a1 1 0 0 0 1-1v-9.2l1 .7c.35.3.9.25 1.2-.1.3-.35.25-.9-.1-1.2L12 3z" />);
  }
  return igBase(p, <>
    <path d="M3.8 10.6 12 3.5l8.2 7.1" />
    <path d="M5.8 9.6V20a1 1 0 0 0 1 1h3.4v-5.8h3.6V21h3.4a1 1 0 0 0 1-1V9.6" />
  </>);
}

export function IconIgSearch(p: IconProps & { filled?: boolean }) {
  if (p.filled) {
    return igFill(p, <>
      <circle cx="10.8" cy="10.8" r="7" />
      <path d="m15.9 15.9 4.9 4.9" stroke="currentColor" strokeWidth={2.6} strokeLinecap="round" />
    </>);
  }
  return igBase(p, <>
    <circle cx="11" cy="11" r="6.8" />
    <path d="m16 16 4.7 4.7" />
  </>);
}

export function IconIgChat(p: IconProps & { filled?: boolean }) {
  if (p.filled) {
    return igFill(p, <path d="M21.2 3.1 3.7 10c-.85.35-1 1.45-.3 2.05l6.4 4.2 4.2 6.4c.6.7 1.7.55 2.05-.3l6.9-17.5c.3-.85-.3-1.65-1.15-1.85-.2-.05-.4-.05-.6.1z" />);
  }
  return igBase(p, <>
    <path d="M21.2 3.2 3.8 10.1l6.9 2.7 2.7 6.9 7.8-16.5z" />
    <path d="M21.2 3.2 10.7 12.8" />
  </>);
}

export function IconIgBookmark(p: IconProps & { filled?: boolean }) {
  if (p.filled) {
    return igFill(p, <path d="M6.5 3.5h11a1 1 0 0 1 1 1V20.8a.75.75 0 0 1-1.2.6L12 17.4l-5.3 4a.75.75 0 0 1-1.2-.6V4.5a1 1 0 0 1 1-1z" />);
  }
  return igBase(p, <path d="M6.8 3.8h10.4v16.9L12 16.8l-5.2 3.9V3.8z" />);
}

export function IconReels(p: IconProps & { filled?: boolean }) {
  if (p.filled) {
    // Transparent play cutout (even-odd), never a painted triangle:
    // reads on the dark Reels bar and on a light selected pill alike.
    return igFill(p, <path fillRule="evenodd" d="M7.2 3.2h9.6a4 4 0 0 1 4 4v9.6a4 4 0 0 1-4 4H7.2a4 4 0 0 1-4-4V7.2a4 4 0 0 1 4-4zm3.1 5.5 5.2 3.3-5.2 3.3V8.7z" />);
  }
  return igBase(p, <>
    <rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3" />
    <path d="m10.5 8.9 4.6 3.1-4.6 3.1V8.9z" fill="currentColor" stroke="none" />
  </>);
}

export function IconIgHeart(p: IconProps & { filled?: boolean }) {
  const d = "M12 20.5C6.5 16.8 3.2 13.5 3.2 9.9 3.2 7.2 5.2 5 7.8 5c1.7 0 3.2.9 4.2 2.3C13 5.9 14.5 5 16.2 5c2.6 0 4.6 2.2 4.6 4.9 0 3.6-3.3 6.9-8.8 10.6z";
  return p.filled ? igFill(p, <path d={d} />) : igBase(p, <path d={d} />);
}

export function IconVolume(p: IconProps & { muted?: boolean }) {
  return igBase(p, <>
    <path d="M4.2 9.5v5h3.3L12 19V5L7.5 9.5H4.2z" fill="currentColor" stroke="none" />
    {p.muted ? (
      <path d="m15.5 9.5 5 5m0-5-5 5" />
    ) : (
      <>
        <path d="M15.5 9.3a3.9 3.9 0 0 1 0 5.4" />
        <path d="M18 6.9a7.3 7.3 0 0 1 0 10.2" />
      </>
    )}
  </>);
}

export function IconIgCreate(p: IconProps) {
  return igBase(p, <><rect x="3.8" y="3.8" width="16.4" height="16.4" rx="3"/><path d="M12 8.5v7M8.5 12h7"/></>);
}

export function IconIgPlay(p: IconProps) {
  return igFill(p, <><path d="M8.2 5.8v12.4L18.8 12 8.2 5.8z"/></>);
}

export function IconIgEye(p: IconProps) {
  return igBase(p, <><path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.7"/></>);
}

export function IconSparkle(p: IconProps) {
  return igFill(p, <><path d="M12 3.2 13.8 10 20.6 11.8l-6.8 1.8L12 20.4l-1.8-6.8L3.4 11.8 10.2 10 12 3.2z"/></>);
}

export function IconIgComment(p: IconProps) {
  return igBase(p, <><path d="M20.5 11.5a8.5 8.5 0 0 1-12.4 7.5L3.5 20.5l1.2-4.4A8.5 8.5 0 1 1 20.5 11.5z"/></>);
}

export function IconIgRepost(p: IconProps) {
  return igBase(p, <><path d="M7.2 7h9.6l-2.8-2.8"/><path d="M16.8 17H7.2l2.8 2.8"/><path d="M16.8 7v3M7.2 17v-3"/></>);
}

// --- TikTok-style filled rail glyphs (Reels right rail) ------------------
// Solid silhouettes like TikTok's action rail: filled heart, filled
// speech bubble with three punched-out dots, filled bookmark and the
// curved share arrow. Same 24 canvas as the rest of the family.

export function IconTkHeart(p: IconProps) {
  return fillBase(p, <path d="M12 20.8C6.4 17 3 13.6 3 9.8 3 7 5.1 4.8 7.7 4.8c1.7 0 3.3.9 4.3 2.4 1-1.5 2.6-2.4 4.3-2.4 2.6 0 4.7 2.2 4.7 5 0 3.8-3.4 7.2-9 11z" />);
}

export function IconTkComment(p: IconProps) {
  // Bubble with a bottom-left tail; the three dots are real holes
  // (even-odd), so they show the video through them like TikTok.
  const dot = (cx: number) =>
    `M${cx - 1.15} 11.4a1.15 1.15 0 1 0 2.3 0a1.15 1.15 0 1 0-2.3 0z`;
  return fillBase(p, (
    <path
      fillRule="evenodd"
      d={`M12 3.2c5 0 9 3.6 9 8.1s-4 8.1-9 8.1c-1 0-2-.15-2.9-.45L4.2 20.6l.9-3.7C3.8 15.4 3 13.5 3 11.3c0-4.5 4-8.1 9-8.1z${dot(7.6)}${dot(12)}${dot(16.4)}`}
    />
  ));
}

export function IconTkBookmark(p: IconProps) {
  return fillBase(p, <path d="M7.4 3.6h9.2c1.1 0 2 .9 2 2v13.9c0 1-1.1 1.6-1.9 1L12 17l-4.7 3.5c-.8.6-1.9 0-1.9-1V5.6c0-1.1.9-2 2-2z" />);
}

export function IconTkShare(p: IconProps) {
  // TikTok's share arrow, redrawn clean: a broad arrow head on the
  // right, a thick shaft that curves down-left into a pointed tail
  // at the bottom-left, and a concave inner curve so the silhouette
  // reads as a swoosh at rail size instead of a play triangle.
  return fillBase(p, <path d="M21.1 10.9 13.6 3.7c-.6-.58-1.6-.15-1.6.68v3.94C7.7 8.86 4.5 12.06 3.06 17.86c-.2.83.85 1.4 1.5.82 2.02-2.9 4.3-4.32 7.44-4.46v3.94c0 .83 1 1.26 1.6.68l7.5-7.2c.5-.47.5-1.27 0-1.74Z" />);
}

export function IconIgMoreLines(p: IconProps) {
  return igBase(p, <><path d="M4.5 9.2h15"/><path d="M4.5 14.8h15"/></>);
}

export function IconChevronDown(p: IconProps) {
  return igBase(p, <><path d="m5.5 9.2 6.5 6.5 6.5-6.5"/></>);
}

export function IconPlayCircle(p: IconProps) {
  return igBase(p, <><circle cx="12" cy="12" r="8.3"/><path d="m10.3 8.9 4.6 3.1-4.6 3.1V8.9z" fill="currentColor" stroke="none"/></>);
}

export function IconInfoCircle(p: IconProps) {
  return igBase(p, <><circle cx="12" cy="12" r="8.3"/><path d="M12 11.2v4.8"/><Dot cx={12} cy={8.1} r={1.05}/></>);
}

export function IconCheckCircle(p: IconProps) {
  return igBase(p, <><circle cx="12" cy="12" r="8.3"/><path d="m8.6 12.4 2.4 2.4 4.4-5"/></>);
}

export function IconXCircle(p: IconProps) {
  return igBase(p, <><circle cx="12" cy="12" r="8.3"/><path d="m9.6 9.6 4.8 4.8m0-4.8-4.8 4.8"/></>);
}

export function IconReport(p: IconProps) {
  return igBase(p, <><path d="M5.5 20.5v-16a1 1 0 0 1 1.4-.9L12 6l5.1-2.4a1 1 0 0 1 1.4.9v8.7a1 1 0 0 1-1.4.9L12 12l-5.1 2.4"/><path d="M12 8.3v3.2"/><Dot cx={12} cy={14.4} r={1.05}/></>);
}

export function IconStoryPlus(p: IconProps) {
  return igBase(p, <><circle cx="12" cy="12" r="8.3" strokeDasharray="3.4 3"/><path d="M12 8.6v6.8M8.6 12h6.8"/></>);
}

export function IconWhatsApp(p: IconProps) {
  return igBase(p, <><path d="M19.8 11.8a7.9 7.9 0 0 1-11.5 7L4.2 20l1.2-4A7.9 7.9 0 1 1 19.8 11.8z"/><path d="M9.3 8.7c.2-.5.5-.5.8-.5h.6c.2 0 .4 0 .6.5l.7 1.8c.1.2 0 .4-.1.6l-.6.7a6.3 6.3 0 0 0 2.8 2.8l.7-.6c.2-.2.4-.2.6-.1l1.8.7c.5.2.5.4.5.6v.6c0 .3 0 .6-.5.8-2.8 1.1-8.4-4.5-7.3-7.3.2-.5.5-.5.8-.5" fill="currentColor" stroke="none"/></>);
}

export function IconShareNodes(p: IconProps) {
  return igBase(p, <><circle cx="6" cy="12" r="2.6"/><circle cx="17.5" cy="5.5" r="2.6"/><circle cx="17.5" cy="18.5" r="2.6"/><path d="m8.4 10.8 6.7-4M8.4 13.2l6.7 4"/></>);
}

export function IconLinkCopy(p: IconProps) {
  return igBase(p, <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 1 0-5.7-5.7l-1.5 1.5"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 1 0 5.7 5.7l1.5-1.5"/></>);
}


// --- Chat family additions (same family contract) ----------
export function IconPhone(p: IconProps) {
  return base(p, <path d="M5.5 4h3.4l1.5 4.2-2.1 1.6a12.6 12.6 0 0 0 5.9 5.9l1.6-2.1L20 15.1v3.4a1.8 1.8 0 0 1-1.9 1.8C10.6 19.7 4.3 13.4 3.7 5.9A1.8 1.8 0 0 1 5.5 4z" />);
}
export function IconVideo(p: IconProps) {
  return base(p, <><rect x="3.5" y="7" width="12" height="10" rx="3"/><path d="m15.5 10.8 4.6-2.7a.8.8 0 0 1 1.2.7v6.4a.8.8 0 0 1-1.2.7l-4.6-2.7"/></>);
}
export function IconMic(p: IconProps) {
  return base(p, <><rect x="9" y="3.5" width="6" height="11" rx="3"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v2.5"/></>);
}
export function IconCompose(p: IconProps) {
  return base(p, <><path d="M13.5 5.5H6a2.5 2.5 0 0 0-2.5 2.5v10A2.5 2.5 0 0 0 6 20.5h10a2.5 2.5 0 0 0 2.5-2.5v-7.5"/><path d="m14.8 4.2 3.5-1 1 3.5-7.6 7.6-3.9 1 1-3.9 6-7.2z"/></>);
}
export function IconSticker(p: IconProps) {
  return base(p, <><path d="M5 4.5h14a1.5 1.5 0 0 1 1.5 1.5v7.5L13 21H6a2.5 2.5 0 0 1-2.5-2.5V6A1.5 1.5 0 0 1 5 4.5z"/><path d="M13 21v-6a1.5 1.5 0 0 1 1.5-1.5h6"/><Dot cx={9} cy={10} r={1}/><Dot cx={15} cy={10} r={1}/><path d="M9.2 13.2a4 4 0 0 0 5.6 0"/></>);
}
export function IconGift(p: IconProps) {
  return base(p, <><rect x="4" y="10" width="16" height="4"/><path d="M5.5 14v6h13v-6M12 10v10M12 10a2.7 2.7 0 1 1 2.7-2.7c0 1.8-2.7 2.7-2.7 2.7zm0 0a2.7 2.7 0 1 0-2.7-2.7c0 1.8 2.7 2.7 2.7 2.7z"/></>);
}
export function IconArchive(p: IconProps) {
  return base(p, <><rect x="3.5" y="4.5" width="17" height="4.5" rx="2.4"/><path d="M5.5 9v9a1.5 1.5 0 0 0 1.5 1.5h10A1.5 1.5 0 0 0 18.5 18V9M9.5 13h5"/></>);
}
export function IconReply(p: IconProps) {
  return base(p, <><path d="M9.5 6 4.5 11l5 5"/><path d="M4.5 11H14a5.5 5.5 0 0 1 5.5 5.5V20"/></>);
}
export function IconSmile(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.3"/><Dot cx={9} cy={10} r={1}/><Dot cx={15} cy={10} r={1}/><path d="M8.4 14a5 5 0 0 0 7.2 0"/></>);
}
export function IconAttach(p: IconProps) {
  return base(p, <path d="m19.5 11.2-7.8 7.8a4.6 4.6 0 0 1-6.5-6.5l7.9-7.9a3.1 3.1 0 0 1 4.4 4.4l-7.8 7.8a1.6 1.6 0 0 1-2.3-2.3l7-7"/>);
}

export function IconMenu(p: IconProps) {
  return base(p, <><path d="M4.5 7.2h15M4.5 12h15M4.5 16.8h15"/></>);
}

export function IconChevronLeft(p: IconProps) {
  return igBase(p, <path d="m14.8 5.5-6.3 6.5 6.3 6.5"/>);
}

// --- Create sheet + Settings additions (same family contract) ----------
export function IconChevronRight(p: IconProps) {
  return igBase(p, <path d="m9.2 5.5 6.3 6.5-6.3 6.5" />);
}
export function IconBroadcast(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/><path d="M8.6 8.6a4.8 4.8 0 0 0 0 6.8M15.4 8.6a4.8 4.8 0 0 1 0 6.8M6.2 6.2a8.2 8.2 0 0 0 0 11.6M17.8 6.2a8.2 8.2 0 0 1 0 11.6"/></>);
}
export function IconClock(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.3"/><path d="M12 7.5V12l3 2"/></>);
}
export function IconHelpCircle(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="8.3"/><path d="M9.8 9.4a2.3 2.3 0 1 1 3.2 2.1c-.7.3-1 .8-1 1.7"/><Dot cx={12} cy={16.6} r={1.05}/></>);
}
export function IconTranslate(p: IconProps) {
  return base(p, <><path d="M4 6h9M8.5 4v2c0 3.4-2 6.6-4.5 8.5M6 9.5c1.2 2.3 3.4 4.4 6 5.5"/><path d="m13 20 4.2-9.5L21.4 20M14.6 16.8h5.2"/></>);
}
export function IconAtSign(p: IconProps) {
  return base(p, <><circle cx="12" cy="12" r="3.6"/><path d="M15.6 9.5v5a2.7 2.7 0 0 0 5.4 0V12a8.8 8.8 0 1 0-3.4 6.9"/></>);
}
export function IconEyeOff(p: IconProps) {
  return base(p, <><path d="M4 5.5 20 18.5"/><path d="M10.6 6.2A9.6 9.6 0 0 1 12 6c5.8 0 9.2 6 9.2 6a17.5 17.5 0 0 1-3.4 3.9M6.6 8.4A16.8 16.8 0 0 0 2.8 12S6.2 18 12 18c1.2 0 2.3-.3 3.3-.7"/><path d="M9.9 9.9a2.9 2.9 0 0 0 4 4"/></>);
}
export function IconHighlights(p: IconProps) {
  return igBase(p, <><circle cx="12" cy="12" r="8.3"/><path d="M12 7.8l1.3 2.7 3 .4-2.2 2.1.5 3L12 14.6l-2.6 1.4.5-3-2.2-2.1 3-.4L12 7.8z"/></>);
}

// --- Consolidated from chat / sheets (one family, no inline copies) ---
export function IconArrowLeft(p: IconProps) {
  return base(p, <><path d="M20 12H4.8"/><path d="m10.6 5.8-6.1 6.2 6.1 6.2"/></>);
}
export function IconMegaphone(p: IconProps) {
  return base(p, <><path d="M3.5 10.5v3a1.8 1.8 0 0 0 1.8 1.8h1.7l11 5.2V3.5L7 8.7H5.3A1.8 1.8 0 0 0 3.5 10.5z"/><path d="M7 15.3v2.9A1.9 1.9 0 0 0 8.9 20h.2A1.9 1.9 0 0 0 11 18.1v-1.7"/></>);
}
export function IconForward(p: IconProps) {
  return base(p, <path d="M13 5.5 20 12l-7 6.5v-4C7.5 14.5 4.8 16 3 18c.6-5.5 3.4-9 10-9.5v-3Z"/>);
}
export function IconCopy(p: IconProps) {
  return base(p, <><rect x="9" y="9" width="11" height="11" rx="3"/><path d="M5 15H4.8A1.8 1.8 0 0 1 3 13.2v-8.4A1.8 1.8 0 0 1 4.8 3h8.4A1.8 1.8 0 0 1 15 4.8V5"/></>);
}
export function IconDownload(p: IconProps) {
  return base(p, <path d="M12 4v10.6m0 0 4.4-4.4M12 14.6 7.6 10.2M4.8 19.5h14.4"/>);
}
export function IconFileDoc(p: IconProps) {
  return base(p, <><path d="M7 3.5h6L18 8v11.2a1.8 1.8 0 0 1-1.8 1.8H7.8A1.8 1.8 0 0 1 6 19.2V4.5A1 1 0 0 1 7 3.5Z"/><path d="M13 3.5V8h5"/></>);
}
export function IconLocationPin(p: IconProps) {
  return base(p, <><path d="M12 21s-6.5-5.4-6.5-10.2A6.5 6.5 0 0 1 12 4a6.5 6.5 0 0 1 6.5 6.8C18.5 15.6 12 21 12 21Z"/><circle cx="12" cy="10.8" r="2.4"/></>);
}
export function IconEye(p: IconProps & { off?: boolean }) {
  return base(p, <><path d="M2.8 12S6.2 5.8 12 5.8 21.2 12 21.2 12 17.8 18.2 12 18.2 2.8 12 2.8 12z"/><circle cx="12" cy="12" r="2.9"/>{p.off && <path d="m4.2 4.2 15.6 15.6"/>}</>);
}
export function IconPlay(p: IconProps) {
  return fillBase(p, <path d="M8.2 5.6v12.8a1 1 0 0 0 1.5.87L19.6 13a1 1 0 0 0 0-1.74L9.7 4.73A1 1 0 0 0 8.2 5.6z"/>);
}
export function IconPause(p: IconProps) {
  return fillBase(p, <><rect x="6.4" y="5" width="3.6" height="14" rx="1.8"/><rect x="14" y="5" width="3.6" height="14" rx="1.8"/></>);
}
export function IconLockSmall(p: IconProps) {
  return base(p, <><rect x="5.5" y="10.5" width="13" height="9.5" rx="3"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 7 0v2.5"/></>);
}
export function IconLockOff(p: IconProps) {
  return base(p, <><rect x="5.5" y="10.5" width="13" height="9.5" rx="3"/><path d="M8.5 10.5V8a3.5 3.5 0 0 1 6.8-1.2"/><path d="M4.2 4.2l15.6 15.6"/></>);
}
