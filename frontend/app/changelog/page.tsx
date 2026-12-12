import Link from "next/link";
import { PublicPage, PublicSection } from "../../components/PublicPage";

export const metadata = {
  title: "Changelog | Dixlen",
  description:
    "What has shipped on Dixlen: real accounts, end-to-end encrypted DMs, reels, stories, comments, notes, and notifications.",
};

const linkCls =
  "font-semibold text-vk-violet-ink hover:underline dark:text-vk-violet-light";

function Items({ items }: { items: string[] }) {
  return (
    <ul className="list-disc space-y-1.5 pl-5">
      {items.map((item) => (
        <li key={item}>{item}</li>
      ))}
    </ul>
  );
}

export default function ChangelogPage() {
  return (
    <PublicPage
      title="Changelog"
      intro="What has actually shipped on Dixlen, newest first. No roadmap promises here, only things you can use today."
      current="/changelog"
    >
      <PublicSection title="December 2026: real accounts and real conversation">
        <Items
          items={[
            "Real accounts with a username and password. The demo account entry is gone: sign-in is real, and guests land on the sign-in page.",
            "Recovery codes instead of email reset. Your code is shown once at signup, can be re-issued from Settings, and is the way back in if you forget your password.",
            "End-to-end encrypted private direct messages, with typing indicators, presence, and read receipts.",
            "Groups and channels with their own photos, plus group and channel creation by username.",
            "Labelled AI chat profiles, so a bot is never disguised as a person.",
          ]}
        />
      </PublicSection>
      <PublicSection title="December 2026: posting, reels, and stories">
        <Items
          items={[
            "Real posts with photos, likes, reposts, and comments. You can edit and delete your own posts, schedule a post for later, and see stats on what you shared.",
            "Reels with sound, in a full-screen vertical feed, with per-reel pause and like.",
            "Stories with a profile ring and full-screen viewer that expire after 24 hours, plus Highlights to keep the ones that matter.",
            "Notes, with replies that land in your direct messages. Story replies work the same way.",
            "Sharing a post into a chat, with a preview card the other person can open.",
          ]}
        />
      </PublicSection>
      <PublicSection title="December 2026: finding people and staying in control">
        <Items
          items={[
            "Search with history and real view counts, and profile links in the form /@username.",
            "Real notifications for likes, follows, comments, and messages.",
            "Private accounts, plus block and mute lists, in Settings.",
            "A merged Discover and Explore, so finding people and posts happens in one place.",
          ]}
        />
      </PublicSection>
      <PublicSection title="Before that">
        <p>
          Dixlen started as an open-source project built in the open.
          The full history, including everything above, is in the{" "}
          <a
            href="https://github.com/MrtinMlr/Dixlen"
            target="_blank"
            rel="noreferrer"
            className={linkCls}
          >
            GitHub repository
          </a>
          . Found something broken in a release? The{" "}
          <Link href="/contact" className={linkCls}>
            Contact page
          </Link>{" "}
          says how to report it.
        </p>
      </PublicSection>
    </PublicPage>
  );
}
