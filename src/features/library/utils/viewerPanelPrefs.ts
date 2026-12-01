
const promptExpandedStorageKey = "library-media-viewer:prompt-expanded";
const promptPanelWidthStorageKey = "library-media-viewer:prompt-panel-width";
const filmstripVisibleStorageKey = "library-media-viewer:filmstrip-visible";

/**
 * 大图查看器右侧面板上次展示的是完整提示词还是素材信息。
 * 默认素材信息（与历史行为一致）；用户切换后持久化，下次打开跟随上次。
 */
export function getStoredViewerPromptExpanded(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(promptExpandedStorageKey) === "true";
  } catch {
    return false;
  }
}

export function storeViewerPromptExpanded(isExpanded: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(promptExpandedStorageKey, isExpanded ? "true" : "false");
  } catch {
  }
}

/** 读取上次记忆的提示词面板宽度；无有效值时返回 defaultWidth。 */
export function getStoredPromptPanelWidth(defaultWidth: number): number {
  if (typeof window === "undefined") return defaultWidth;
  try {
    const raw = window.localStorage.getItem(promptPanelWidthStorageKey);
    const parsed = raw === null ? NaN : Number(raw);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : defaultWidth;
  } catch {
    return defaultWidth;
  }
}

export function storePromptPanelWidth(width: number): void {
  if (typeof window === "undefined" || !Number.isFinite(width) || width <= 0) return;
  try {
    window.localStorage.setItem(promptPanelWidthStorageKey, String(Math.round(width)));
  } catch {
  }
}

/** 缩略图胶片条上次是否展开；默认收起。 */
export function getStoredFilmstripVisible(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return window.localStorage.getItem(filmstripVisibleStorageKey) === "true";
  } catch {
    return false;
  }
}

export function storeFilmstripVisible(isVisible: boolean): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(filmstripVisibleStorageKey, isVisible ? "true" : "false");
  } catch {
  }
}
