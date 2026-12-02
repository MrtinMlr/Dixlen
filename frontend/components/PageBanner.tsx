import type { ReactNode } from "react";

// Shared page banner — the template's .section-banner, 1:1:
// background is the real banner-bg.png (violet→cyan gradient with the
// hex pattern baked into the image), icon is the real 184x172 section
// icon PNG at bottom-left (92x86 below 960px), title 2.25rem/700 white,
// text 1rem/500 white. Desktop: min-height 160px, padding
// 52px 60px 0 200px. Mobile (<=960px): flex, height 86px, padding
// 0 28px 0 108px, title 1.5rem, text hidden.

export type BannerArtKind =
  | "feed"
  | "groups"
  | "members"
  | "friends"
  | "forums"
  | "shop"
  | "default";

// The template ships 11 section icons; there is no friends icon (use
// the members icon) and no shop icon (use search = browsing).
const ART_ICON: Record<BannerArtKind, string> = {
  feed: "/vk/banner/newsfeed-icon.png",
  groups: "/vk/banner/groups-icon.png",
  members: "/vk/banner/members-icon.png",
  friends: "/vk/banner/members-icon.png",
  forums: "/vk/banner/forums-icon.png",
  shop: "/vk/banner/search-icon.png",
  default: "/vk/banner/newsfeed-icon.png",
};

export function PageBanner({
  title,
  subtitle,
  art = "default",
  action,
}: {
  title: string;
  subtitle?: string;
  art?: BannerArtKind;
  action?: ReactNode;
}) {
  return (
    <section className="relative flex h-[86px] items-center rounded-xl bg-[url(/vk/banner-bg.png)] bg-cover bg-center bg-no-repeat pl-[108px] pr-7 min-[961px]:block min-[961px]:h-auto min-[961px]:min-h-[160px] min-[961px]:pb-0 min-[961px]:pl-[200px] min-[961px]:pr-[60px] min-[961px]:pt-[52px]">
      <img
        src={ART_ICON[art]}
        alt=""
        aria-hidden="true"
        className="absolute bottom-0 left-0 h-[86px] w-[92px] min-[961px]:h-[172px] min-[961px]:w-[184px]"
      />
      <div className="relative min-w-0">
        <h1 className="text-2xl font-bold text-white min-[961px]:text-4xl">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-2.5 hidden text-base font-medium text-white min-[961px]:block">
            {subtitle}
          </p>
        ) : null}
      </div>
      {action ? (
        <div className="relative ml-auto shrink-0 min-[961px]:absolute min-[961px]:right-[60px] min-[961px]:top-[52px] min-[961px]:ml-0">
          {action}
        </div>
      ) : null}
    </section>
  );
}
