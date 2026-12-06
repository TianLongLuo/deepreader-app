// An earlier bookmark may have been deleted; the item count alone is no longer a unique suffix.
export function nextBookmarkLabel(bookmarks: readonly {label: string}[]): string {
  const labels = new Set(bookmarks.map(bookmark => bookmark.label));
  let number = bookmarks.length + 1;
  while (labels.has(`Bookmark ${number}`)) number++;
  return `Bookmark ${number}`;
}
