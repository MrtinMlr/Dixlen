import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import { Suspense } from "react";
import "./globals.css";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { OfflineBanner } from "../components/OfflineBanner";
import { Shell } from "../components/Shell";
import { ServiceWorkerRegister } from "../components/ServiceWorkerRegister";
import { TokenSync } from "../components/TokenSync";
import { ReauthProvider } from "../components/ReauthDialog";
import { assetUrl } from "../lib/asset";
import { AuthProvider } from "../lib/auth";
import { IS_DEMO } from "../lib/demo";

// Dixlen typography: one sans family (Inter) for everything — body,
// headings and the wordmark. The rebuild's design system has no
// display face; `font-display` still resolves to Inter so the landing
// logo mark and loading wordmark keep working.
const inter = Inter({
  variable: "--font-inter",
  subsets: ["latin"],
  weight: ["400", "500", "600", "700", "800", "900"],
  // Explicit: text renders in the fallback immediately and swaps to
  // Inter when it arrives (next/font's default, pinned so a future
  // config change cannot silently regress it to block/optional).
  display: "swap",
});

// Chat (and every composer) needs the layout viewport to shrink when
// the Android keyboard opens (interactiveWidget: resizes-content),
// otherwise fixed/sticky composers hide behind the keyboard. And
// viewportFit cover is what makes env(safe-area-inset-*) non-zero on
// notched phones, so the bottom nav clears the home indicator.
export const viewport: Viewport = {
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
  interactiveWidget: "resizes-content",
  // Browser chrome follows the app background in each scheme
  // (vk-bg #fafafa / vk-dark-bg #0c0c0f in globals.css).
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: "#fafafa" },
    { media: "(prefers-color-scheme: dark)", color: "#0c0c0f" },
  ],
};

// Canonical origin for the current deployment (GitHub Pages subpath).
// Absolute URLs below are deliberate: relative metadata URLs resolve
// against metadataBase, and a root-relative path would drop /Dixlen.
const SITE_URL = "https://mrtinmlr.github.io/Dixlen/";
const SITE_DESCRIPTION =
  "Dixlen social community: profiles, feed, groups, and messages.";
const OG_IMAGE = {
  url: "https://mrtinmlr.github.io/Dixlen/og-image.png",
  width: 1200,
  height: 630,
  alt: "Dixlen logo",
};

// No title.template: public pages already carry full titles
// ("Privacy | Dixlen"), so a template would double the suffix.
// Routes set their own full "X | Dixlen" title (page metadata or a
// segment layout for client pages); signed-in routes also set
// robots noindex there. This root block is the fallback + social card.
export const metadata: Metadata = {
  metadataBase: new URL(SITE_URL),
  title: "Dixlen",
  description: SITE_DESCRIPTION,
  applicationName: "Dixlen",
  icons: {
    icon: [
      { url: "/Dixlen/logo.svg", type: "image/svg+xml" },
      { url: "/Dixlen/icons/icon-32.png", sizes: "32x32", type: "image/png" },
      { url: "/Dixlen/icons/icon-16.png", sizes: "16x16", type: "image/png" },
    ],
    apple: [{ url: "/Dixlen/icons/apple-touch-icon.png", sizes: "180x180" }],
  },
  alternates: { canonical: SITE_URL },
  openGraph: {
    type: "website",
    siteName: "Dixlen",
    title: "Dixlen",
    description: SITE_DESCRIPTION,
    url: SITE_URL,
    images: [OG_IMAGE],
  },
  twitter: {
    card: "summary_large_image",
    title: "Dixlen",
    description: SITE_DESCRIPTION,
    images: [OG_IMAGE],
  },
  appleWebApp: {
    capable: true,
    title: "Dixlen",
    statusBarStyle: "default",
  },
};

// Structured data: what Dixlen is, nothing it is not (no ratings, no
// price, no user counts). Kept in sync with the metadata above.
const JSON_LD = {
  "@context": "https://schema.org",
  "@type": "SoftwareApplication",
  name: "Dixlen",
  description: SITE_DESCRIPTION,
  url: SITE_URL,
  applicationCategory: "SocialNetworkingApplication",
  operatingSystem: "Web",
  image: OG_IMAGE.url,
};

// Sets the initial theme class before first paint (no flash). Reads the
// saved preference, falls back to the OS setting.
// iOS installed-app startup images (generated at build time by
// scripts/generate-icons.mjs into public/splash/). Media queries
// match CSS pixels + pixel ratio per device class, light and dark.
const APPLE_SPLASH: Array<[number, number, number, number]> = [
  // [imageW, imageH, cssW, cssH] with ratio = imageW / cssW
  [1290, 2796, 430, 932],
  [1179, 2556, 393, 852],
  [1170, 2532, 390, 844],
  [1242, 2688, 414, 896],
  [828, 1792, 414, 896],
  [750, 1334, 375, 667],
  [1536, 2048, 768, 1024],
  [1668, 2388, 834, 1194],
  [2048, 2732, 1024, 1366],
];

// Content-Security-Policy via <meta> (audit batch B): the static
// export on GitHub Pages cannot set response headers, so the policy
// rides in the document. It must be the first thing in <head> to
// cover everything after it. Production only: Next dev HMR needs
// eval + a localhost socket, and a dev-only relaxation would teach
// the wrong policy. Known meta limits: frame-ancestors and
// report-uri are ignored in <meta> (they need real headers, e.g.
// if Dixlen moves behind Cloudflare), so they are not listed.
// 'unsafe-inline' for scripts/styles is required by the static
// export itself: Next inlines the RSC payload and the theme-init
// script below, and there is no server to mint per-request nonces.
// Everything else is pinned: API + WebSocket to the workers.dev
// origin (or NEXT_PUBLIC_API_URL when the build sets one), media
// from that origin plus blob:/data: previews, images https: wide
// because avatars, saved GIFs and link-preview thumbnails can live
// on arbitrary hosts, frames only YouTube embeds (PostCard).
const API_ORIGIN = (() => {
  try {
    return new URL(
      process.env.NEXT_PUBLIC_API_URL ??
        "https://dixlen-api.dixlen.workers.dev",
    ).origin;
  } catch {
    return "https://dixlen-api.dixlen.workers.dev";
  }
})();
const API_WS_ORIGIN = API_ORIGIN.replace(/^http/, "ws");
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  // https: wide like img-src: saved GIFs / shared media can carry
  // an external https media_url; media elements cannot execute code.
  "media-src 'self' data: blob: https:",
  "font-src 'self' data:",
  `connect-src 'self' ${API_ORIGIN} ${API_WS_ORIGIN}`,
  "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
].join("; ");

const THEME_INIT_SCRIPT = `(function(){try{var t=localStorage.getItem('dixlen-theme');if(t==='dark'||(!t&&window.matchMedia('(prefers-color-scheme: dark)').matches)){document.documentElement.classList.add('dark')}}catch(e){}})();`;

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      dir="ltr"
      suppressHydrationWarning
      className={`${inter.variable} h-full antialiased`}
    >
      <head>
        {process.env.NODE_ENV === "production" && (
          <meta httpEquiv="Content-Security-Policy" content={CSP} />
        )}
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
        {/* PWA manifest: manual link via assetUrl() so the href
            carries the /Dixlen basePath in the static export and is
            root-relative at a domain root. The manifest's own URLs
            are relative, so they resolve correctly under either. */}
        <link rel="manifest" href={assetUrl("/manifest.webmanifest")} />
        {APPLE_SPLASH.flatMap(([w, h, cssW, cssH]) =>
          [false, true].map((dark) => (
            <link
              key={`${w}x${h}-${dark ? "dark" : "light"}`}
              rel="apple-touch-startup-image"
              href={assetUrl(
                `/splash/apple-${w}x${h}${dark ? "-dark" : ""}.png`,
              )}
              media={`(device-width: ${cssW}px) and (device-height: ${cssH}px) and (-webkit-device-pixel-ratio: ${w / cssW}) and (orientation: portrait) and (prefers-color-scheme: ${dark ? "dark" : "light"})`}
            />
          )),
        )}
        {/* The API is a separate origin; warm the connection before
            the first feed/messages fetch needs it. API_ORIGIN (not a
            hard-coded host) so a NEXT_PUBLIC_API_URL build preconnects
            to the origin it will actually call; it is also the origin
            the CSP above allows. Font loading needs no preconnect:
            next/font self-hosts Inter with display:"swap" (see the
            inter config at the top), so no Google Fonts origin is
            contacted at runtime. */}
        <link rel="preconnect" href={API_ORIGIN} crossOrigin="anonymous" />
        <link rel="dns-prefetch" href={API_ORIGIN} />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(JSON_LD) }}
        />
      </head>
      <body className="min-h-full bg-vk-bg font-sans text-vk-text dark:bg-vk-dark-bg dark:text-vk-dark-text">
        {/* Ambient violet light field (globals.css .dx-ambient):
            fixed, behind everything, purely decorative. */}
        <div aria-hidden="true" className="dx-ambient" />
        {/* First focusable element on every page: keyboard users skip
            the header/rail straight to <main id="main-content">. */}
        <a href="#main-content" className="dx-skip-link">
          Skip to content
        </a>
        <ServiceWorkerRegister />
        {/* Outside the boundary so the offline state stays visible
            even if the shell below crashes into the fallback. */}
        <OfflineBanner />
        <ErrorBoundary>
          <AuthProvider>
            <Suspense fallback={null}>
              <TokenSyncServer />
            </Suspense>
            <ReauthProvider>
              <Shell>{children}</Shell>
            </ReauthProvider>
          </AuthProvider>
        </ErrorBoundary>
      </body>
    </html>
  );
}

// Reads the session cookie in its own Suspense boundary so the root
// layout (and the auto-generated /_not-found route) can still
// prerender: <TokenSync> mirrors a server-action login into
// localStorage for the API client.
//
// DEMO MODE: no cookie to read (cookies() is a dynamic API the static
// export cannot use) — the demo user is already signed in client-side.
async function TokenSyncServer() {
  if (IS_DEMO) return null;
  const serverToken = (await cookies()).get("dixlen_token")?.value ?? null;
  return <TokenSync serverToken={serverToken} />;
}
