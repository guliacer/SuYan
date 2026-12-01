export function compareOrderKey(a: string, b: string): number {
  return a.localeCompare(b, "en", { numeric: true });
}

/** Compare real creation instants; malformed legacy dates stay at the bottom. */
export function compareCreationTimeNewestFirst(left: { createdAt: string }, right: { createdAt: string }): number {
  const leftParsed = Date.parse(left.createdAt);
  const rightParsed = Date.parse(right.createdAt);
  const leftTime = Number.isFinite(leftParsed) ? leftParsed : Number.NEGATIVE_INFINITY;
  const rightTime = Number.isFinite(rightParsed) ? rightParsed : Number.NEGATIVE_INFINITY;
  return leftTime === rightTime ? 0 : leftTime > rightTime ? -1 : 1;
}

/** New entries lead, while every existing manual relative position is retained. */
export function prependPromptEntries<T extends { orderKey: string }>(created: readonly T[], existing: readonly T[]): T[] {
  if (!created.length) return [...existing];
  const orderedExisting = [...existing].sort((left, right) => compareOrderKey(left.orderKey, right.orderKey));
  return [...created, ...orderedExisting].map((entry, index) => ({ ...entry, orderKey: String(index).padStart(10, "0") }));
}

export function createOrderKey(before?: string | null, after?: string | null): string {
  if (!before && !after) return "m";
  if (!before) return `${after ?? "m"}0`;
  if (!after) return `${before}z`;
  return `${before}~${after}`;
}
