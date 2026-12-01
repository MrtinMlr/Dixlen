import Link from "next/link";

export const metadata = {
  title: "Privacy — Dixlen",
  description: "How Dixlen handles your data, in plain language.",
};

export default function PrivacyPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        Privacy
      </h1>
      <p className="mt-1.5 text-sm font-medium text-vk-text-alt">
        Last updated December 2026. Plain language, no legalese.
      </p>

      <div className="mt-6 space-y-6 rounded-xl bg-white p-7 text-sm font-medium leading-7 text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text">
        <section>
          <h2 className="text-base font-semibold">What we store</h2>
          <p className="mt-2 text-vk-text-alt">
            Your email address, username, and password (stored hashed, never
            in plain text). Your profile details, posts, comments, reactions,
            friend connections, group memberships, and messages — the things
            you put on Dixlen in order to use it.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">What we do with it</h2>
          <p className="mt-2 text-vk-text-alt">
            We show your public profile, posts, and group activity to other
            members, because that is what a community is. Private messages
            are shown only to the people in the conversation. We do not sell
            your data, and we do not show it to advertisers.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">Cookies</h2>
          <p className="mt-2 text-vk-text-alt">
            We use one cookie, <code>dixlen_token</code>, to keep you signed
            in, and your browser keeps your theme and notification
            preferences on your own device. There are no tracking or
            advertising cookies.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">Deleting your data</h2>
          <p className="mt-2 text-vk-text-alt">
            You can edit or delete your profile information from{" "}
            <Link href="/settings" className="font-semibold text-vk-violet hover:underline">
              Settings
            </Link>
            . If you want your whole account removed, contact us through the
            site and we will delete it.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">Changes</h2>
          <p className="mt-2 text-vk-text-alt">
            If this page changes in a way that matters, we will say so here
            and update the date at the top.
          </p>
        </section>
      </div>
    </div>
  );
}
