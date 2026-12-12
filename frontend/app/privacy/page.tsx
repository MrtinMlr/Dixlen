import Link from "next/link";
import { IS_DEMO } from "../../lib/demo";
import { PublicFooter } from "../../components/PublicPage";

export const metadata = {
  title: "Privacy | Dixlen",
  description: "How Dixlen handles your data, in plain language.",
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-[680px] px-4 py-8 sm:px-6">
      <header className="mb-8 flex min-h-11 items-center justify-between gap-4">
        <Link
          href="/"
          className="flex min-h-11 items-center text-lg font-bold tracking-tight text-vk-text hover:underline dark:text-vk-dark-text"
        >
          Dixlen
        </Link>
        <Link
          href="/login"
          className="flex min-h-11 items-center text-sm font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light"
        >
          Back to sign in
        </Link>
      </header>
      <h1 className="text-[22px] font-bold text-vk-text dark:text-vk-dark-text">
        Privacy
      </h1>
      <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Last updated December 2026. Plain language, no legalese.
      </p>

      <div className="dx-card mt-6 space-y-6 p-5 text-[15px] leading-7 text-vk-text sm:p-7 dark:text-vk-dark-text">
        {IS_DEMO && (
          <section>
            <h2 className="text-base font-bold">Demo preview</h2>
            <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
              This public preview mixes sample people and sample content
              (marked Demo) with real accounts. Demo personas are not real
              Dixlen accounts.
            </p>
          </section>
        )}
        <section>
          <h2 className="text-base font-bold">What we store</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Your email address, username, and password (stored hashed, never
            in plain text). Your profile details, posts, comments, reactions,
            friend connections, group memberships, and messages: the things
            you put on Dixlen in order to use it.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">What we do with it</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            We show your public profile, posts, and group activity to other
            members, because that is what a community is. Private messages
            are shown only to the people in the conversation. We do not sell
            your data, and we do not show it to advertisers.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Cookies</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            We use one cookie, <code>dixlen_token</code>, to keep you signed
            in, and your browser keeps your theme and notification
            preferences on your own device. There are no tracking or
            advertising cookies.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Deleting your data</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            You can edit or delete your profile information from{" "}
            <Link href="/settings" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Settings
            </Link>
            . If you want your whole account removed, contact us through the
            site and we will delete it.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Changes</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            If this page changes in a way that matters, we will say so here
            and update the date at the top.
          </p>
        </section>
      </div>
      <PublicFooter current="/privacy" />
    </div>
  );
}
