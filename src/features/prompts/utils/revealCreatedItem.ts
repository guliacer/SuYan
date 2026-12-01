/** Native scrolling also reveals an item inside a nested project-card scroller. */
export function revealCreatedItem(root: HTMLElement | null, id: string): boolean {
  if (!root) return false;
  const item = Array.from(root.querySelectorAll<HTMLElement>("[data-created-item-id]"))
    .find((element) => element.dataset.createdItemId === id);
  if (!item) return false;
  item.scrollIntoView({ block: "nearest", inline: "nearest", behavior: "auto" });
  return true;
}
