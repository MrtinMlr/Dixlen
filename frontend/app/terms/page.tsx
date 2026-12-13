import Link from "next/link";
import { PublicFooter } from "../../components/PublicPage";

export const metadata = {
  title: "Terms | Dixlen",
  description: "The short, plain rules for using Dixlen.",
};

export default function TermsPage() {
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
        Terms
      </h1>
      <p className="mt-1 text-sm text-vk-text-alt dark:text-vk-dark-muted">
        Last updated 13 December 2026. Short and plain.
      </p>

      <div className="dx-card mt-6 space-y-6 p-5 text-[15px] leading-7 text-vk-text sm:p-7 dark:text-vk-dark-text">
        <section>
          <h2 className="text-base font-bold">Who can use Dixlen</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            You must be at least 13 years old to create a Dixlen account. If
            you are under 13, you may not create one. If the law where you
            live sets a higher minimum age for using a service like this,
            that higher age applies instead.
          </p>
        </section>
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
          <h2 className="text-base font-bold">Your account and recovery code</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            One account per person. Keep your password to yourself; you are
            responsible for what happens on your account.
          </p>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen collects no email address, so there is no email password
            reset. Your recovery code, shown once when you sign up, is the
            only way back in if you forget your password. Saving it
            somewhere safe is your responsibility: we store only its hash and
            cannot show it to you again or recover your account for you. If
            you lose both your password and your recovery code, the account
            is gone for good. While you are signed in, you can generate a
            new recovery code in Settings.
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
            data. Keep copies of anything that matters to you. You can
            download your data or delete your account yourself in Settings;
            see the{" "}
            <Link href="/privacy" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Privacy page
            </Link>{" "}
            for how your data is handled.
          </p>
        </section>
      </div>
      <PublicFooter current="/terms" />
    </div>
  );
}
