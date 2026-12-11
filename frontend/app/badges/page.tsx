// Badges, demo-only section (see marketplace/page.tsx). The badges
// are the demo user's collection: milestone badges in groups, earned
// vs locked, plus tenure badges (1 week → 1 year). The rendering lives
// in components/BadgesTab.tsx — the same component the profile's
// Badges tab imports — so the page and the profile never drift apart.
"use client";

import { IS_DEMO } from "../../lib/demo";
import { BadgesTab } from "../../components/BadgesTab";
import { NotOpenYet, PageBanner } from "../../components/DemoSections";

export default function BadgesPage() {
  if (!IS_DEMO) {
    return (
      <NotOpenYet
        title="Badges aren't open yet"
        text="Earning badges needs the live server. This page is part of the demo preview."
      />
    );
  }

  return (
    <div className="mx-auto max-w-[880px]">
      <PageBanner
        title="Badges"
        subtitle="Badges you have earned, and the ones still to go. Badges are earned, never bought."
      />

      <div className="mt-2">
        <BadgesTab username="marina" />
      </div>
    </div>
  );
}
