import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";

export const metadata = {
  title: "Contact | Dixlen",
  description:
    "How to reach the Dixlen team: GitHub issues for bugs and ideas, and in-app help for account questions.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

export default function ContactPage() {
  return (
    <PublicPage
      title="Contact"
      intro="Two honest ways to reach us. There is no support email address, so please do not write to one you find elsewhere."
      current="/contact"
    >
      <PublicSection title="Bugs, ideas, and questions about the code">
        <p>
          Dixlen is open source, and its issue tracker is public. Open an
          issue on{" "}
          <a
            href="https://github.com/MrtinMlr/Dixlen/issues"
            target="_blank"
            rel="noreferrer"
            className={linkCls}
          >
            GitHub
          </a>{" "}
          for a bug you can reproduce, a feature idea, or a question about
          how something works. Say what you did, what you expected, and
          what happened instead. Screenshots help. Please do not post
          your password or recovery code in an issue, ever. Nobody from
          Dixlen will ask for them.
        </p>
      </PublicSection>
      <PublicSection title="Help inside the app">
        <p>
          If you already have an account, sign in and open{" "}
          <Link href="/settings" className={linkCls}>
            Settings
          </Link>
          , then Help. That is the route for account questions, including
          asking for your account to be removed. For a person who is
          bothering you, blocking and muting live in Settings too, and
          the{" "}
          <Link href="/guidelines" className={linkCls}>
            Community guidelines
          </Link>{" "}
          explain what we act on.
        </p>
      </PublicSection>
      <PublicSection title="Locked out of your account?">
        <p>
          Use Forgot password on the{" "}
          <Link href="/login" className={linkCls}>
            sign-in page
          </Link>{" "}
          with the recovery code you saved at signup. There is no email
          reset, and we cannot recover an account when both the password
          and the recovery code are lost. The{" "}
          <Link href="/faq" className={linkCls}>
            FAQ
          </Link>{" "}
          explains why, and how to get a fresh code from Settings while
          you are still signed in.
        </p>
      </PublicSection>
      <PublicSection title="How fast will you hear back?">
        <p>
          Dixlen is a small project, so replies are not instant and there
          is no promised response time. Clear, specific reports get
          answered first because they can be acted on right away.
        </p>
      </PublicSection>
    </PublicPage>
  );
}
