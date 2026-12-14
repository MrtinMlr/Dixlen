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
      <PublicSection title="Account questions">
        <p>
          Most account actions are self-serve in{" "}
          <Link href="/settings" className={linkCls}>
            Settings
          </Link>
          : downloading your data, deleting your account, a fresh
          recovery code, and blocking and muting. Posts, messages,
          conversations and accounts can be reported from inside the
          app; see the{" "}
          <Link href="/moderation" className={linkCls}>
            Moderation page
          </Link>{" "}
          for what a report can and cannot cover. There is no help
          centre, so for anything Settings
          cannot do, including appealing a moderation decision, use the
          GitHub route above and keep private details out of the public
          issue. The{" "}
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
