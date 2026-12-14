import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";

export const metadata = {
  title: "Transparency | Dixlen",
  description:
    "What Dixlen can and cannot see, what is stored, and how moderation and appeals work, in plain language.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

// Transparency (audit batch B): one public page that states the
// architecture limits plainly, including the unflattering parts
// (metadata, readable group/media content, provider backups).
// No invented statistics, no request counts, no promises about
// future legal process that a small project cannot verify.
export default function TransparencyPage() {
  return (
    <PublicPage
      title="Transparency"
      intro="What Dixlen can see, what it cannot, and where the limits are. Last updated 14 December 2026."
      current="/transparency"
    >
      <PublicSection title="What we cannot read">
        <p>
          Text and captions in one-to-one chats are end-to-end encrypted
          once both people have an encryption key. The server stores
          ciphertext it cannot decrypt, so neither we nor anyone who
          obtained the database could read those messages. Your private
          key stays on your device, or in an encrypted backup protected
          by a passphrase only you know.
        </p>
      </PublicSection>
      <PublicSection title="What the server can read">
        <p>
          Everything else is stored in a form the server can read,
          because the service needs it to work: posts, comments,
          profiles, group and channel messages, chats with AI bots,
          and all media (photos, videos, voice messages, stickers,
          GIFs, shared posts), including media sent inside an
          otherwise encrypted chat. Messages sent before the other
          person has an encryption key are also stored readable, and
          the chat labels that state instead of pretending otherwise.
        </p>
        <p>
          Metadata is not encrypted either. The server necessarily
          sees who talks to whom, in which conversation, and when, plus
          account and membership records. Our hosting provider,
          Cloudflare, processes traffic and stores the database, so it
          sees connection metadata such as IP addresses. Anyone who
          tells you a service like this sees no metadata is not being
          straight with you.
        </p>
      </PublicSection>
      <PublicSection title="What we do not collect">
        <p>
          Accounts are a username and a password. We collect no email
          address and no phone number, which is also why there is no
          email password reset and the recovery code matters. There
          are no ads, no advertising or tracking cookies, and no
          third-party analytics. We do not sell data. The{" "}
          <Link href="/privacy" className={linkCls}>
            Privacy page
          </Link>{" "}
          lists what is stored, how export works (encrypted messages
          stay ciphertext in the export, because the server cannot
          decrypt them), and what deletion does and does not remove,
          including provider backups aging out on the provider&apos;s
          schedule rather than vanishing instantly.
        </p>
      </PublicSection>
      <PublicSection title="Moderation and appeals">
        <p>
          The{" "}
          <Link href="/guidelines" className={linkCls}>
            Community guidelines
          </Link>{" "}
          and{" "}
          <Link href="/terms" className={linkCls}>
            Terms
          </Link>{" "}
          say what is not allowed, and the{" "}
          <Link href="/moderation" className={linkCls}>
            Moderation page
          </Link>{" "}
          explains reporting, its limits (encrypted one-to-one text
          cannot be reviewed, because the server never holds it
          readable), actions and appeals. We may remove content or,
          for repeated or serious problems, an account. Posts,
          messages, conversations and accounts can be reported from
          inside the app; for anything that does not cover, use the
          route on the{" "}
          <Link href="/contact" className={linkCls}>
            Contact page
          </Link>
          . If you believe a decision about your content or account was
          wrong, say so through that route with your username and what
          happened, and a person will review it. Do not post private
          details or your password or recovery code in a public issue.
          Dixlen is a small project, so we do not promise a response
          time.
        </p>
      </PublicSection>
      <PublicSection title="Open source, checkable claims">
        <p>
          The code is public on{" "}
          <a
            href="https://github.com/MrtinMlr/Dixlen"
            target="_blank"
            rel="noreferrer"
            className={linkCls}
          >
            GitHub
          </a>{" "}
          under the AGPL-3.0 license. That license covers the code; it
          does not transfer anyone&apos;s posts, and running your own
          copy does not make it Dixlen. The{" "}
          <Link href="/changelog" className={linkCls}>
            Changelog
          </Link>{" "}
          lists what has actually shipped. Where this page and the code
          disagree, the code is the truth and this page is a bug worth
          reporting.
        </p>
      </PublicSection>
      <PublicSection title="Requests for data">
        <p>
          We can only ever hand over what exists. End-to-end encrypted
          message text does not exist in readable form on the server,
          so it cannot be produced by us. Readable content and
          metadata do exist, as described above, and we will not
          pretend otherwise. This page will be updated if that picture
          changes in a way that matters.
        </p>
      </PublicSection>
      <PublicSection title="Government requests">
        <p>
          As of 14 December 2026, Dixlen has received no requests from
          any government or law-enforcement body for user data, and
          has disclosed no user data in response to such a request.
          That is the whole report: zero requests, zero disclosures.
          If that ever changes, this section will be updated with the
          number of requests and what was disclosed, as far as the
          law allows saying so. Note the limits above still apply to
          any request: end-to-end encrypted message text cannot be
          produced, because it does not exist in readable form on the
          server, while readable content and metadata do exist.
        </p>
      </PublicSection>
    </PublicPage>
  );
}
