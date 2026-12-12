import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";

export const metadata = {
  title: "About | Dixlen",
  description:
    "Dixlen is an independent, open-source community built around small groups and real conversation.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

export default function AboutPage() {
  return (
    <PublicPage
      title="About Dixlen"
      intro="A small, independent community for the people you actually like talking to."
      current="/about"
    >
      <PublicSection title="Why Dixlen exists">
        <p>
          Most social networks are built for endless scrolling past
          strangers. Dixlen is built the other way around: small groups,
          channels, and direct conversations with people you chose, plus
          posts, reels, and stories from them. The feed is members-only
          on purpose. You sign in first, then you see your community,
          not a public stage.
        </p>
      </PublicSection>
      <PublicSection title="Independent and open source">
        <p>
          Dixlen is an independent project, not a product of a large
          platform. The code is public on{" "}
          <a
            href="https://github.com/MrtinMlr/Dixlen"
            target="_blank"
            rel="noreferrer"
            className={linkCls}
          >
            GitHub
          </a>{" "}
          under the AGPL-3.0 license, so anyone can read how it works,
          report a problem, or run their own copy. We do not sell your
          data and we do not show it to advertisers. The{" "}
          <Link href="/privacy" className={linkCls}>
            Privacy page
          </Link>{" "}
          explains, in plain language, what is stored and why.
        </p>
      </PublicSection>
      <PublicSection title="International, with Iranian creators first">
        <p>
          Dixlen is for everyone, anywhere. It is being built with
          Iranian creators first, because they are the community it
          started with and the people whose feedback shapes it today.
          If you create, post, or run a small group, in Persian, in
          English, or in any language, you are welcome here.
        </p>
      </PublicSection>
      <PublicSection title="Private conversations">
        <p>
          Private direct messages are end-to-end encrypted: they are
          encrypted on your device and only the person you are talking
          to can read them. Group and channel messages are protected in
          transit and shown only to their members. We label the
          difference honestly in the app instead of claiming everything
          is encrypted the same way.
        </p>
        <p>
          Accounts use a username and password, with a recovery code you
          save at signup. There is no email password reset, so that code
          matters. The{" "}
          <Link href="/faq" className={linkCls}>
            FAQ
          </Link>{" "}
          covers what to do if you lose it.
        </p>
      </PublicSection>
      <PublicSection title="Still growing, in the open">
        <p>
          Dixlen is young and still being built. Features ship when they
          work, and the{" "}
          <Link href="/changelog" className={linkCls}>
            Changelog
          </Link>{" "}
          lists what has actually landed. If something is missing or
          broken, the{" "}
          <Link href="/contact" className={linkCls}>
            Contact page
          </Link>{" "}
          says how to reach us.
        </p>
      </PublicSection>
    </PublicPage>
  );
}
