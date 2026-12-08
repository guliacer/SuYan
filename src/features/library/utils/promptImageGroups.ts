import type { LibraryItem } from "../types/library";
import { isVideoMediaFile } from "./mediaFileTypes";
import type { PromptCardData, PromptGroupIdentity } from "./promptFilters";
import { toPromptGroupIdentity } from "./promptFilters";

export type PromptImageGroup = {
  id: string;
  primaryItem: PromptCardData;
  items: PromptCardData[];
  previewItems: PromptCardData[];
};

export function groupPromptImages(cards: PromptCardData[], likedImageIds: readonly string[]): PromptImageGroup[] {
  const groupedCards = new Map<string, PromptCardData[]>();
  const groupOrder = new Map<string, number>();

  for (const card of cards) {
    const groupKey = getPromptImageGroupKey(card);
    if (!groupOrder.has(groupKey)) {
      groupOrder.set(groupKey, groupOrder.size);
    }
    const group = groupedCards.get(groupKey);

    if (group) {
      group.push(card);
    } else {
      groupedCards.set(groupKey, [card]);
    }
  }

  return Array.from(groupedCards.entries())
    .map(([groupKey, groupCards]) => {
      const items = sortPromptGroupImages(groupCards);

      return {
        id: groupKey,
        primaryItem: items[0],
        items,
        previewItems: items.slice(0, 4),
      };
    })
    .sort((first, second) => (groupOrder.get(first.id) ?? 0) - (groupOrder.get(second.id) ?? 0));
}

export function getPromptImageGroupItems(
  currentItem: PromptCardData,
  cards: PromptCardData[],
  likedImageIds: readonly string[],
): PromptCardData[] {
  const currentGroupKey = getPromptImageGroupKey(currentItem);
  const groupItems = cards.filter((card) => getPromptImageGroupKey(card) === currentGroupKey);

  return sortPromptGroupImages(groupItems);
}

export function spreadPromptGroupImages(groups: PromptImageGroup[]): PromptCardData[] {
  const spreadItems: PromptCardData[] = [];
  const maxGroupLength = Math.max(0, ...groups.map((group) => group.items.length));

  for (let imageIndex = 0; imageIndex < maxGroupLength; imageIndex += 1) {
    for (const group of groups) {
      const item = group.items[imageIndex];

      if (item) {
        spreadItems.push(item);
      }
    }
  }

  return spreadItems;
}

export function resolvePromptGroupPatchItemIds(
  items: readonly LibraryItem[],
  itemId: string,
  patch: Partial<LibraryItem>,
): string[] {
  if (!shouldSyncPromptGroupPatch(patch)) {
    return [itemId];
  }

  const baseItem = items.find((item) => item.id === itemId);

  if (!baseItem) {
    return [itemId];
  }

  const title = normalizeGroupText(baseItem.title);
  const prompt = normalizeGroupText(baseItem.prompt);
  const negativePrompt = normalizeGroupText(baseItem.negativePrompt);
  const owner = baseItem.accountOwnerUid || null;
  const baseGroupKey = getPromptImageGroupKey(toPromptGroupIdentity(baseItem));

  return items
    // Reject unrelated content before running semantic tag normalization.
    .filter((item) => normalizeGroupText(item.title) === title &&
      normalizeGroupText(item.prompt) === prompt &&
      normalizeGroupText(item.negativePrompt) === negativePrompt &&
      (item.accountOwnerUid || null) === owner)
    .filter((item) => getPromptImageGroupKey(toPromptGroupIdentity(item)) === baseGroupKey)
    .map((item) => item.id);
}

function sortPromptGroupImages(items: PromptCardData[]): PromptCardData[] {
  const originalOrder = new Map(items.map((item, index) => [item.id, index]));

  return [...items].sort((first, second) => sortByPromptCardOrder(first, second, originalOrder));
}

function sortByPromptCardOrder(
  first: PromptCardData,
  second: PromptCardData,
  originalOrder: ReadonlyMap<string, number>,
): number {
  const shouldPreferVideoMedia = first.promptType === "video" && second.promptType === "video";
  const firstVideoMediaWeight = shouldPreferVideoMedia && isVideoMediaFile(first.imageFileName) ? 1 : 0;
  const secondVideoMediaWeight = shouldPreferVideoMedia && isVideoMediaFile(second.imageFileName) ? 1 : 0;

  return (
    secondVideoMediaWeight - firstVideoMediaWeight ||
    first.createdAt - second.createdAt ||
    first.updatedAt - second.updatedAt ||
    (originalOrder.get(first.id) ?? 0) - (originalOrder.get(second.id) ?? 0)
  );
}

export function getPromptImageGroupKey(card: PromptGroupIdentity): string {
  const title = normalizeGroupText(card.title);
  const prompt = normalizeGroupText(card.prompt);
  const negativePrompt = normalizeGroupText(card.negativePrompt);
  const tags = card.tags.map(normalizeGroupText).filter(Boolean).sort().join("|");
  const category = normalizeGroupText(card.category);

  if (!title && !prompt && !negativePrompt && !tags && (!category || category === "未分类")) {
    return `blank:${card.createdAt}${card.accountOwnerUid ? `\n${card.accountOwnerUid}` : ""}`;
  }

  return [title, prompt, negativePrompt, tags, category, ...(card.accountOwnerUid ? [card.accountOwnerUid] : [])].join("\n");
}

function shouldSyncPromptGroupPatch(patch: Partial<LibraryItem>): boolean {
  return [
    "title",
    "prompt",
    "negativePrompt",
    "category",
    "categoryId",
    "categoryConfidence",
    "categorySource",
    "tags",
    "generationMethod",
    "promptType",
  ].some((key) => Object.prototype.hasOwnProperty.call(patch, key));
}

function normalizeGroupText(value: string): string {
  return value.trim().replace(/\s+/g, " ").toLowerCase();
}
