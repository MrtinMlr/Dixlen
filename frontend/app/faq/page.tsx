import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";
import FaqSearch from "./FaqSearch";

export const metadata = {
  title: "FAQ | Dixlen",
  description:
    "Common questions about Dixlen: accounts, recovery codes, encryption, privacy, and getting started.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

export default function FaqPage() {
  return (
    <PublicPage
      title="Frequently asked questions"
      intro="Short answers, in plain language. If yours is not here, the Contact page says how to ask."
      current="/faq"
    >
      <FaqSearch><PublicSection title="What is Dixlen?">
        <p>
          A community built around small groups and real conversation:
          posts, reels, stories, notes, groups, channels, and direct
          messages, without a giant public feed. The{" "}
          <Link href="/about" className={linkCls}>
            About page
          </Link>{" "}
          has the longer version.
        </p>
      </PublicSection>
      <PublicSection title="Why do I have to sign in to see anything?">
        <p>
          Mostly on purpose. Dixlen is a members-only community: the
          feed, search, groups and messages only appear after login.
          The one exception is a public profile link (/@username),
          which guests can view; private accounts still hide their
          posts from guests, and following or messaging asks you to
          sign in first. Creating an account is free and takes a
          username and a password.
        </p>
      </PublicSection>
      <PublicSection title="What is the recovery code, and why is there no email reset?">
        <p>
          When you create your account you get a recovery code, shown
          once. Save it somewhere safe. Dixlen accounts are not tied to
          an email reset flow, so if you forget your password, that code
          is the only way back in. It stops working after each reset and
          you get a new one. While signed in, you can get a fresh code
          from Settings.
        </p>
        <p>
          If both your password and your recovery code are lost, the
          account cannot be recovered, by us or anyone else. That is the
          honest trade-off of not collecting reset details.
        </p>
      </PublicSection>
      <PublicSection title="Are my messages encrypted?">
        <p>
          Text in private direct messages is end-to-end encrypted once
          both of you have an encryption key, so only you and the
          person you are talking to can read it. Media and voice
          messages are not covered, group and channel messages are
          shown only to their members but stored readable on the
          server, and messages sent before the other person has a key
          are readable on the server too. The app labels which state a
          chat is in, and the{" "}
          <Link href="/transparency" className={linkCls}>
            Transparency page
          </Link>{" "}
          explains the limits, including metadata.
        </p>
      </PublicSection>
      <PublicSection title="Who can see my profile and posts?">
        <p>
          Other members can see your public profile and posts, because
          that is how a community works. You can switch to a private
          account in Settings, and block or mute accounts there too. The{" "}
          <Link href="/privacy" className={linkCls}>
            Privacy page
          </Link>{" "}
          lists what is stored. Your data is not sold and is not shown
          to advertisers.
        </p>
      </PublicSection>
      <PublicSection title="What are the AI profiles?">
        <p>
          Some profiles on Dixlen are AI chats. They are labelled AI
          wherever they appear, with a description of what they are, so
          you always know when you are talking to a bot and not a person.
        </p>
      </PublicSection>
      <PublicSection title="Does Dixlen cost anything?">
        <p>
          Creating an account and using Dixlen is free. There is no paid
          plan to buy right now, and nothing in the app asks for payment
          details.
        </p>
      </PublicSection>
      <PublicSection title="Is Dixlen really open source?">
        <p>
          Yes. The code is on{" "}
          <a
            href="https://github.com/MrtinMlr/Dixlen"
            target="_blank"
            rel="noreferrer"
            className={linkCls}
          >
            GitHub
          </a>{" "}
          under the AGPL-3.0 license. You can read it, report problems,
          suggest changes, or run your own copy.
        </p>
      </PublicSection>
      <PublicSection title="How do I delete my account?">
        <p>
          Both are self-serve in Settings: download your data first if
          you want a copy, then Delete account, confirmed with your
          password. It is permanent. The{" "}
          <Link href="/privacy" className={linkCls}>
            Privacy page
          </Link>{" "}
          explains what deletion removes, what survives by design, and
          why provider backups age out instead of vanishing instantly.
        </p>
      </PublicSection>
      <PublicSection title="I found a bug. Where do I report it?">
        <p>
          On{" "}
          <a
            href="https://github.com/MrtinMlr/Dixlen/issues"
            target="_blank"
            rel="noreferrer"
            className={linkCls}
          >
            GitHub issues
          </a>
          , with what you did and what happened. Never include your
          password or recovery code in a report.
        </p>
      </PublicSection>
    </FaqSearch></PublicPage>
  );
}
