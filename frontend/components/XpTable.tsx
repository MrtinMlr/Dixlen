// XpTable: XP has no backend yet, so no earning rules or level
// privileges are published as if they were live.
export function XpTable() {
  return (
    <div className="dx-card px-6 py-10 text-center">
      <h2 className="text-base font-bold text-vk-text dark:text-vk-dark-text">
        XP is not connected yet
      </h2>
      <p className="mx-auto mt-1 max-w-sm text-sm leading-6 text-vk-text-alt dark:text-vk-dark-muted">
        Nothing earns XP on Dixlen yet. When XP opens, exactly what earns it
        will be published here.
      </p>
    </div>
  );
}
