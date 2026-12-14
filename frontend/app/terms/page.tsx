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
        Last updated 14 December 2026. Short and plain.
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
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            There is no separate teen account type and no age-based
            defaults: Dixlen does not ask your date of birth, so it
            cannot tell a 13-year-old account from any other. Every new
            account starts public, with the same settings. If you are
            under 18, consider switching your account to private in
            Settings and being careful about what you post and who you
            talk to; a parent or guardian who is concerned about an
            account can reach us through the{" "}
            <Link href="/contact" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Contact page
            </Link>
            .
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
            You keep ownership of what you post; posting does not
            transfer it to Dixlen. By posting it here you give Dixlen a
            non-exclusive permission to store it and show it to the
            members your settings allow, and to do the technical things
            that requires, such as resizing images, making thumbnails,
            and keeping provider backups. That permission exists only to
            run the service: it is not a right to sell your work or use
            it in advertising. When you delete a post or your account,
            the permission ends for that content, except for copies
            other members have already shared into their own posts or
            messages, and backup copies that age out on the
            provider&apos;s schedule (see the{" "}
            <Link href="/privacy" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Privacy page
            </Link>
            ). Do not post things you do not have the right to share.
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
            problems, remove the account. If you think a decision about
            your content or account was wrong, you can appeal through
            the route on the{" "}
            <Link href="/contact" className="font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light">
              Contact page
            </Link>
            : give your username and what happened, and a person will
            review it. Keep private details, your password, and your
            recovery code out of any public report. Dixlen is a small
            project, so there is no promised response time, and an
            appeal does not guarantee the decision changes.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Open-source code</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            The Dixlen code is public under the AGPL-3.0 license, so you
            may read, modify, and run it under that license&apos;s terms.
            The license covers the code only: it gives no rights to
            other members&apos; posts or messages, and a copy you run is
            your own service, not Dixlen. If you modify Dixlen and let
            people use your version over a network, section 13 of the
            AGPL requires you to offer those users the corresponding
            source code of your modified version.
          </p>
        </section>
        <section>
          <h2 className="text-base font-bold">Availability and applicable law</h2>
          <p className="mt-2 text-vk-text-alt dark:text-vk-dark-muted">
            Dixlen may not be available everywhere, and access can be
            restricted or withdrawn where providing the service would
            break applicable law, including sanctions and export-control
            rules, or where our hosting providers restrict access. Do
            not use Dixlen in a way that breaks the law that applies to
            you. Nothing here promises the service will be reachable
            from any particular place or network.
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
