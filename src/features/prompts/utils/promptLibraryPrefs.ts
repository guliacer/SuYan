import type { PromptLibraryFilters, PromptLibraryWorkspaceFilter } from "../types";
export type { PromptLibraryFilters, PromptLibraryWorkspaceFilter } from "../types";

const LEGACY_STORAGE_KEY = "suyan.promptLibrary.filters.v1";
const WORKSPACE_FILTERS: readonly PromptLibraryWorkspaceFilter[] = ["all", "favorite", "recent", "frequent"];

/** 搜索是临时操作，不随页签、分类和标签一起恢复。 */
export function normalizePromptLibraryFilters(input: unknown): PromptLibraryFilters {
  const source = typeof input === "object" && input !== null
    ? input as Record<string, unknown>
    : {};
  return {
    workspaceFilter: WORKSPACE_FILTERS.includes(source.workspaceFilter as PromptLibraryWorkspaceFilter)
      ? source.workspaceFilter as PromptLibraryWorkspaceFilter
      : "all",
    categoryFilter: typeof source.categoryFilter === "string" && source.categoryFilter.trim()
      ? source.categoryFilter.trim()
      : "all",
    tagFilter: typeof source.tagFilter === "string" ? source.tagFilter : "",
  };
}

export function isPromptLibraryFilters(input: unknown): input is PromptLibraryFilters {
  if (typeof input !== "object" || input === null) return false;
  const source = input as Record<string, unknown>;
  return WORKSPACE_FILTERS.includes(source.workspaceFilter as PromptLibraryWorkspaceFilter)
    && typeof source.categoryFilter === "string"
    && source.categoryFilter.trim().length > 0
    && typeof source.tagFilter === "string";
}

/** 仅迁移旧版本的浏览器偏好；正式保存和恢复均走 view-settings.json。 */
export function readLegacyPromptLibraryFilters(): PromptLibraryFilters | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(LEGACY_STORAGE_KEY);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return null;
    return normalizePromptLibraryFilters(parsed);
  } catch {
    return null;
  }
}
