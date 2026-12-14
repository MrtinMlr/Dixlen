import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";

export const metadata = {
  title: "Moderation | Dixlen",
  description:
    "How moderation works on Dixlen: what can be reported, what the server can and cannot review, actions, and appeals.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

// Moderation policy (docs/legal batch): describes the reporting that
// actually exists (in-app report endpoint + PostCard UI, migration
// 0023) and its hard limit — encrypted 1:1 text cannot be reviewed,
// because the server never holds it in readable form. No invented
// review times, team sizes, or statistics.
export default function ModerationPage() {
  return (
    <PublicPage
      title="Moderation"
      intro="What can be reported, what we can actually review, what happens next, and how to appeal. Last updated 14 December 2026."
      current="/moderation"
    >
      <PublicSection title="The rules being enforced">
        <p>
          The{" "}
          <Link href="/guidelines" className={linkCls}>
            Community guidelines
          </Link>{" "}
          are the everyday rules and the{" "}
          <Link href="/terms" className={linkCls}>
            Terms
          </Link>{" "}
          are the short legal version. In brief: no harassment, hate
          speech, spam, impersonation, or sharing someone else&apos;s
          private information; never sexual content involving minors;
          no threats of violence and nothing illegal. Each group and
          channel can add its own rules on top, enforced by its owners
          and admins.
        </p>
      </PublicSection>
      <PublicSection title="How to report">
        <p>
          Signed-in members can report a post, a message, a
          conversation, or an account from inside the app, and can
          block or mute an account at any time. Blocking stops direct
          messages in both directions while the block exists; you do
          not need to wait for a moderation decision to protect
          yourself. Reports are rate-limited, and you can only report
          content you can actually see, so reporting cannot be used to
          probe private accounts or conversations.
        </p>
        <p>
          If you cannot sign in, or the problem is not something the
          in-app report covers, use the route on the{" "}
          <Link href="/contact" className={linkCls}>
            Contact page
          </Link>
          . Keep private details, your password, and your recovery
          code out of any public report.
        </p>
      </PublicSection>
      <PublicSection title="What a report contains">
        <p>
          A report stores who reported whom, the reason, and a
          server-side snapshot of the reported item so it can still be
          reviewed if the original is edited or deleted. For posts and
          for group or channel messages, that snapshot includes an
          excerpt of the content, which the server already holds in
          readable form.
        </p>
        <p>
          One-to-one message text is end-to-end encrypted, so the
          server has no readable copy to snapshot. Reporting an
          encrypted message therefore records metadata only (that it
          was encrypted, its kind, and when it was sent) — never the
          plaintext, which we do not have, and never the ciphertext.
          We cannot review, verify, or act on the wording of an
          encrypted message, and we will not pretend otherwise. If
          someone is harassing you in an encrypted chat, block them;
          a pattern of reports about an account can still be acted on
          even when individual messages cannot be read.
        </p>
      </PublicSection>
      <PublicSection title="What actions we can take">
        <p>
          Depending on severity and history: remove the content, limit
          the account, or remove the account entirely. Sexual content
          involving minors and credible threats of violence are
          removed immediately, with no warning. Repeat or serious
          problems can mean account removal without a prior warning.
          Group and channel owners and admins can also remove members
          from their own spaces.
        </p>
        <p>
          Dixlen is a small project. Reports are reviewed by a person,
          but there is no promised response time and no automated
          decision you need to argue with. We do not publish report
          counts or enforcement statistics we cannot verify; the{" "}
          <Link href="/transparency" className={linkCls}>
            Transparency page
          </Link>{" "}
          says what else is and is not claimed.
        </p>
      </PublicSection>
      <PublicSection title="Appeals">
        <p>
          If you believe a decision about your content or account was
          wrong, say so through the route on the{" "}
          <Link href="/contact" className={linkCls}>
            Contact page
          </Link>{" "}
          with your username and what happened, and a person will
          review it. An appeal does not guarantee the decision
          changes. Because accounts have no email address, there is no
          email notice or email appeal; keep private details out of
          public issues.
        </p>
      </PublicSection>
    </PublicPage>
  );
}
