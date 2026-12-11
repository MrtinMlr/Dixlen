import Link from "next/link";
import { IS_DEMO } from "../../lib/demo";

export const metadata = {
  title: "Terms | Dixlen",
  description: "The short, plain rules for using Dixlen.",
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-[680px] px-4 py-8 sm:px-6">
      <p className="mb-6 text-sm">
        <Link href="/login" className="font-semibold text-vk-violet hover:underline">Back to sign in</Link>
      </p>
      <h1 className="text-[22px] font-bold text-vk-text dark:text-vk-dark-text">
        Terms
      </h1>
      <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Last updated December 2026. Short and plain.
      </p>

      <div className="dx-card mt-6 space-y-6 p-5 text-[15px] leading-7 text-vk-text sm:p-7 dark:text-vk-dark-text">
        {IS_DEMO && (
          <section>
            <h2 className="text-base font-bold">Demo preview</h2>
            <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
              This public preview uses sample people and sample content. It
              shows how Dixlen is meant to work, but moderation, reporting,
              payments and real account removal are not connected in the
              preview.
            </p>
          </section>
        )}
        <section>
          <h2 className="text-base font-bold">Be decent</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            No harassment, hate speech, spam, or impersonating other people.
            Disagree with ideas, not with people. If someone asks you to
            leave them alone, leave them alone.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Your posts are yours</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            You own what you post. By posting it here you give Dixlen
            permission to show it to other members, which is how the site
            works. Do not post things you do not have the right to share.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">One account per person</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Keep your password to yourself. You are responsible for what
            happens on your account.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">What happens if you break the rules</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            We may remove offending posts or, for repeated or serious
            problems, remove the account. If you think a decision was wrong,
            contact us and a person will look at it.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">The service as it is</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen is run as a small community project. We work to keep it
            running, but we cannot promise it will never go down or lose
            data. Keep copies of anything that matters to you. See also the{" "}
            <Link href="/privacy" className="font-semibold text-vk-violet hover:underline">
              Privacy page
            </Link>
            .
          </p>
        </section>
      </div>
    </div>
  );
}
