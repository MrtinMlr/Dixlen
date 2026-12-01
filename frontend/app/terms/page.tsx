import Link from "next/link";

export const metadata = {
  title: "Terms — Dixlen",
  description: "The short, plain rules for using Dixlen.",
};

export default function TermsPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <h1 className="text-2xl font-semibold text-vk-text dark:text-vk-dark-text">
        Terms
      </h1>
      <p className="mt-1.5 text-sm font-medium text-vk-text-alt">
        Last updated December 2026. Short and plain.
      </p>

      <div className="mt-6 space-y-6 rounded-xl bg-white p-7 text-sm font-medium leading-7 text-vk-text shadow-vk-card dark:bg-vk-dark-card dark:text-vk-dark-text">
        <section>
          <h2 className="text-base font-semibold">Be decent</h2>
          <p className="mt-2 text-vk-text-alt">
            No harassment, hate speech, spam, or impersonating other people.
            Disagree with ideas, not with people. If someone asks you to
            leave them alone, leave them alone.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">Your posts are yours</h2>
          <p className="mt-2 text-vk-text-alt">
            You own what you post. By posting it here you give Dixlen
            permission to show it to other members, which is how the site
            works. Do not post things you do not have the right to share.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">One account per person</h2>
          <p className="mt-2 text-vk-text-alt">
            Keep your password to yourself. You are responsible for what
            happens on your account.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">What happens if you break the rules</h2>
          <p className="mt-2 text-vk-text-alt">
            We may remove offending posts or, for repeated or serious
            problems, remove the account. If you think a decision was wrong,
            contact us and a person will look at it.
          </p>
        </section>
        <section>
          <h2 className="text-base font-semibold">The service as it is</h2>
          <p className="mt-2 text-vk-text-alt">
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
