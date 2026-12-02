import type { ReactNode } from "react";
import { assetUrl } from "../lib/asset";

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
// Icons go through assetUrl() so the demo (basePath /Dixlen) requests
// them under the subpath.
const ART_ICON: Record<BannerArtKind, string> = {
  feed: assetUrl("/vk/banner/newsfeed-icon.png"),
  groups: assetUrl("/vk/banner/groups-icon.png"),
  members: assetUrl("/vk/banner/members-icon.png"),
  friends: assetUrl("/vk/banner/members-icon.png"),
  forums: assetUrl("/vk/banner/forums-icon.png"),
  shop: assetUrl("/vk/banner/search-icon.png"),
  default: assetUrl("/vk/banner/newsfeed-icon.png"),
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
  // Background via inline style, not a Tailwind arbitrary-value
  // background class: a class string cannot carry the demo basePath,
  // so the old arbitrary-value class compiled to a root-relative url()
  // that 404s on Pages. assetUrl() bakes the right path in at build.
  // (Do not write that old class name literally anywhere in this
  // file — not even in a comment: Tailwind scans raw file text and
  // would generate the broken utility from it.)
  return (
    <section
      style={{ backgroundImage: `url(${assetUrl("/vk/banner-bg.png")})` }}
      className="relative flex h-[86px] items-center rounded-xl bg-cover bg-center bg-no-repeat pl-[108px] pr-7 min-[961px]:block min-[961px]:h-auto min-[961px]:min-h-[160px] min-[961px]:pb-0 min-[961px]:pl-[200px] min-[961px]:pr-[60px] min-[961px]:pt-[52px]"
    >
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
