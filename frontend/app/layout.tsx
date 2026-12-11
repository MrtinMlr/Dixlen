import type { Metadata, Viewport } from "next";
import { Inter } from "next/font/google";
import { cookies } from "next/headers";
import { Suspense } from "react";
import "./globals.css";
import { Shell } from "../components/Shell";
import { TokenSync } from "../components/TokenSync";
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
};

export const metadata: Metadata = {
  title: "Dixlen",
  description: "Dixlen social community: profiles, feed, groups, and messages.",
};

// Sets the initial theme class before first paint (no flash). Reads the
// saved preference, falls back to the OS setting.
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
        <script dangerouslySetInnerHTML={{ __html: THEME_INIT_SCRIPT }} />
      </head>
      <body className="min-h-full bg-vk-bg text-vk-text dark:bg-vk-dark-bg dark:text-vk-dark-text">
        <AuthProvider>
          <Suspense fallback={null}>
            <TokenSyncServer />
          </Suspense>
          <Shell>{children}</Shell>
        </AuthProvider>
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
