// BadgesTab: badges have no backend yet, so nobody has earned any.
// Honest empty state; the export stays for profile/badges callers.
export function BadgesTab({ username: _username }: { username: string }) {
  return (
    <div className="dx-card px-6 py-10 text-center">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        No badges yet
      </h2>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Badges are not connected yet, so there is nothing earned to show here.
      </p>
    </div>
  );
}
