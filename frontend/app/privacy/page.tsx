import Link from "next/link";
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
        Last updated 14 December 2026. Plain language, no legalese.
      </p>

      <div className="dx-card mt-6 space-y-6 p-5 text-[15px] leading-7 text-vk-text sm:p-7 dark:text-vk-dark-text">
        <section>
          <h2 className="text-base font-bold">Real accounts, age 13 and up</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen uses real accounts only. You must be at least 13 years old
            to create one. If the law where you live sets a higher minimum
            age, that higher age applies instead.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">What we store</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Signing up asks for a username and a password, nothing else. We
            do not collect an email address or a phone number. Your password
            is stored hashed, never in plain text, and so is your recovery
            code. We also store the things you put on Dixlen in order to use
            it: your profile details and photo, posts, comments, reactions,
            follows, group and channel memberships, and messages.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Messages and encryption</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Text in one-to-one chats is end-to-end encrypted once both people
            have an encryption key: it is encrypted on your device, and the
            server stores only ciphertext it cannot read. Until the other
            person has a key, messages in that chat are stored on the server
            in readable form, and the chat tells you so.
          </p>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            The encryption covers message text and captions only. Photos,
            videos and other media, voice messages, stickers, GIFs and
            shared posts are stored in a form the server can read. Groups,
            channels and chats with AI bots are not end-to-end encrypted at
            all: their messages are stored on the server for their members
            or subscribers.
          </p>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Your encryption key lives on one device; there is no automatic
            sync between devices. In Settings you can save an encrypted key
            backup, protected by a passphrase you choose, and restore it on
            a new device. Only the encrypted backup is stored on the server;
            your passphrase never leaves your device, and if you lose it the
            backup cannot be recovered by anyone, including us. Without a
            backup, a new device gets a new key and older encrypted messages
            cannot be read on it. Keys created before key backup existed
            cannot be backed up at all; Settings says so if that applies to
            you.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Metadata</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Encryption protects message text, not metadata. The server
            necessarily records who is in which conversation, who sent
            what and when, memberships, follows, and similar records the
            service runs on. Cloudflare, our hosting provider, also
            processes connection metadata such as IP addresses and
            browser details when your device talks to the server. We do
            not use that metadata for advertising, but we will not claim
            it does not exist.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Where your data lives</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen runs on Cloudflare: the server code runs on Cloudflare
            Workers and the data is stored in a Cloudflare D1 database.
            Uploaded media is stored in that same database for now, until
            dedicated media storage (Cloudflare R2) is switched on. That
            means Cloudflare processes your data as our hosting provider.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">What we do with it</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            We show your profile and posts according to your privacy
            settings: a public profile is visible to anyone with the
            link, including signed-out guests, while a private account
            hides its posts from guests and from members who do not
            follow you. Group activity is shown to group members. Private messages are shown only to the people in
            the conversation. We do not sell your data. There are no ads, no
            trackers and no analytics on Dixlen, and we do not share your
            data with advertisers.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Cookies and local storage</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            We use one cookie, <code>dixlen_token</code>, to keep you signed
            in. Your browser also keeps your sign-in token and preferences
            such as your theme on your own device. There are no tracking or
            advertising cookies.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Your recovery code</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Because we collect no email address, there is no email password
            reset. Instead you get a recovery code when you sign up. It is
            shown once; only its hash is stored, so we cannot show it to you
            again. While you are signed in you can generate a new one in{" "}
            <Link href="/settings" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Settings
            </Link>
            , which replaces the old one. If you forget your password and
            lose your recovery code, there is no way back into the account.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Exporting and deleting your data</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Both are self-serve in{" "}
            <Link href="/settings" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Settings
            </Link>
            , no need to contact us. Download your data gives you one JSON
            file with your profile, posts, comments, followers,
            conversations and your own messages. End-to-end encrypted
            messages appear in the export as ciphertext, exactly as the
            server stores them, because the server cannot decrypt them;
            the export does not contain your private key, so it cannot
            be used to read them without your device or your encrypted
            key backup. Conversation metadata (who, when) is included
            in readable form, like it is on the server.
          </p>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Delete account, confirmed with your password, permanently
            deletes your account, your posts and your messages, and signs
            you out everywhere. It cannot be undone, so download your data
            first if you want a copy. A few things survive by design: groups
            and channels you owned keep existing for their members without
            an owner, people you invited keep their accounts, and media of
            yours that someone else still uses in their own post or message
            stays so their content does not break.
          </p>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Deletion removes your data from the live database. It does
            not instantly erase every backup copy: our hosting provider
            keeps its own database backups and point-in-time restore
            history, and deleted data can remain in those copies until
            they age out on the provider&apos;s schedule, which we do
            not control. We do not keep separate long-term archives of
            deleted accounts, and backup copies are for disaster
            recovery, not a way to keep using deleted data.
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
