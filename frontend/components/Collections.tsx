// Collections (saved-post boards) have no backend yet. Honest
// empty state; no sample collections or saved posts. The export
// and props stay for profile callers.
import type { PostView } from "../lib/api";

export function CollectionsTab({
  isOwn,
}: {
  username: string;
  isOwn: boolean;
  resolvePost: (id: string) => PostView | undefined;
}) {
  return (
    <div className="dx-card mt-3 px-6 py-10 text-center">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        {isOwn ? "No collections yet" : "Saved is private"}
      </h2>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        {isOwn
          ? "Collections are not connected yet, so saved posts cannot be grouped here for now."
          : "Only the owner can see their saved posts."}
      </p>
    </div>
  );
}
