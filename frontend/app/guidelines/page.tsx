import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";

export const metadata = {
  title: "Community guidelines | Dixlen",
  description:
    "The community guidelines for Dixlen: be decent, keep people safe, and what happens when the rules are broken.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

export default function GuidelinesPage() {
  return (
    <PublicPage
      title="Community guidelines"
      intro="Dixlen is a small community, and small communities run on trust. These are the rules that keep it worth being in."
      current="/guidelines"
    >
      <PublicSection title="Be decent to people">
        <p>
          No harassment, bullying, hate speech, or targeted abuse.
          Disagree with ideas, not with people. If someone asks you to
          leave them alone, leave them alone. Do not impersonate other
          people, and do not create accounts to evade a block.
        </p>
      </PublicSection>
      <PublicSection title="Keep people safe">
        <p>
          Never post sexual content involving minors, in any form. No
          threats of violence, no encouraging self-harm, and no sharing
          someone else&apos;s private information, such as their address,
          phone number, or private messages, without their permission.
          Do not post anything illegal where you live or where Dixlen
          operates.
        </p>
      </PublicSection>
      <PublicSection title="Post honestly">
        <p>
          No spam, scams, or misleading links. Do not post content you
          do not have the right to share. If a profile is an AI chat, it
          stays labelled as one. Do not present automated or AI-made
          content as a real person.
        </p>
      </PublicSection>
      <PublicSection title="Respect groups and channels">
        <p>
          Each group and channel can set its own rules on top of these.
          Read them before posting, stay roughly on topic, and respect
          the people who run the room. Owners and admins can remove
          members who break their rules.
        </p>
      </PublicSection>
      <PublicSection title="Protect your own account">
        <p>
          Keep your password and recovery code to yourself. Nobody from
          Dixlen will ever ask for them, in the app or anywhere else.
          You are responsible for what happens on your account, so use a
          password you do not reuse elsewhere.
        </p>
      </PublicSection>
      <PublicSection title="What happens when rules are broken">
        <p>
          Depending on how serious it is, we may remove the content,
          limit the account, or remove the account entirely. Sexual
          content involving minors and credible threats are removed
          immediately, with no warning. If you think a decision was
          wrong, ask through the routes on the{" "}
          <Link href="/contact" className={linkCls}>
            Contact page
          </Link>{" "}
          and a person will look at it.
        </p>
        <p>
          These guidelines sit alongside the{" "}
          <Link href="/terms" className={linkCls}>
            Terms
          </Link>
          . The Terms are the short legal version; this page is the
          everyday one.
        </p>
      </PublicSection>
    </PublicPage>
  );
}
