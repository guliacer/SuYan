import { WebContentsView, shell, session, type BrowserWindow, type Rectangle } from "electron";
import { importImageBuffers } from "../library/imageFiles";
import { Buffer } from "node:buffer";
import { getCurrentGalleryAccessToken } from "../account/accountService";
import { IpcChannelName } from "../../shared/ipcChannels";
import type { ImportImageBuffersResult } from "../library/imageFiles";
import type {
  WebAssistantBounds,
  WebAssistantPrepareInput,
  WebAssistantNavigationState,
  WebAssistantTargetId,
  WebAssistantVisibilityScope,
} from "../../../src/features/library/types/webAssistant";
import {
  WEB_ASSISTANT_CUSTOM_ID,
  WEB_ASSISTANT_GALLERY_URL,
  findWebAssistantSite,
  partitionSlugForTarget,
} from "../../../src/features/library/types/webAssistant";
import { AppError } from "../ipc/errors";
import { normalizeExternalUrl } from "../app/externalUrlPolicy";
import { logger } from "../appLogger";
import { constrainWindowContentBounds } from "../window/windowContentBounds";
import { isGalleryImportDeeplink, runGalleryImport } from "../library/galleryImportDeeplink";

/**
 * 网页助手主进程模块。
 *
 * 与 `electron/main/ai/doubaoWebCanvas.ts` 使用的 `WebContentsView` 能力同源，
 * 但状态机、分区、白名单完全独立：本模块**只为「网页助手」视图存在**，
 * 让用户在素言里直接打开豆包 / 元宝 / Kimi 等平台网页做提示词优化与图像反推，
 * 绕开 `<iframe>` 被平台 X-Frame-Options / CSP 拦死的限制。
 *
 * 与 doubaoWebCanvas 的核心差别：
 * - 不做"后台生成"——进入网页助手时 view 直接可见，用户在网页里自行操作；
 * - 不做登录态轮询/隐藏——平台需要登录就在 view 区里登，cookie 落到独立 partition；
 * - 每个平台一个独立 `persist:webassistant-<platform>` 分区，互不串登录态。
 * - 只保留当前 AI 站点，以及用户要求记忆的一个画廊会话。画廊切走时屏外隐藏
 *   并保持节流，其余 AI 站切走即销毁；主窗口关闭时全部释放。
 *
 * 目标 id：具名平台名（豆包/元宝/…/自定义）、生图网站目录 id（`WEB_ASSISTANT_SITES`）
 * 或自定义网址（跟随 customUrl 传入）。registry 以目标 id 为 key。
 *
 * 本期范围：仅"在素言里打开平台网页"，不做与素材的双向桥
 * （注入 prompt / 抓回结果留下一期）。
 */

const fallbackBounds: Rectangle = { x: 0, y: 0, width: 640, height: 480 };
const offscreenX = -32000;

type PlatformState = {
  view: WebContentsView | null;
  platform: WebAssistantTargetId;
  customUrl: string | null;
  bounds: Rectangle;
  /** 创建该 view 的主窗；销毁时用 contentView.removeChildView 分离。 */
  ownerWindow: BrowserWindow | null;
  /** 当前已加载的 URL，用于「同地址不重复 loadURL」。 */
  currentUrl: string;
  /** bounds 同步期间是否临时屏外（避免视图 0×0 闪烁，与 doubaoCanvas 思路一致）。 */
  offscreen: boolean;
  /** Only the Gallery keeps one suspended session; other sites are still disposed. */
  preserveSession: boolean;
  /** Last ordinary Gallery page; authorization and callback URLs are never return targets. */
  galleryReturnUrl: string;
};

/** 全局单例：以稳定分区 slug 为 key，同域站点（含自定义同域网址）共用 view 与登录态。 */
const registry = new Map<string, PlatformState>();
const ownersWithCloseHandler = new WeakSet<BrowserWindow>();
const visibilityBlockers = new WeakMap<BrowserWindow, Set<WebAssistantVisibilityScope>>();

function publishNavigationState(state: PlatformState): void {
  const ownerWindow = state.ownerWindow;
  const view = state.view;
  if (!ownerWindow || ownerWindow.isDestroyed() || ownerWindow.webContents.isDestroyed()) return;
  const navigationState: WebAssistantNavigationState = {
    platform: state.platform,
    customUrl: state.customUrl,
    canGoBack: Boolean(view && !view.webContents.isDestroyed() && view.webContents.canGoBack()),
  };
  ownerWindow.webContents.send(IpcChannelName.WebAssistantNavigationChanged, navigationState);
}

function applyStateVisibility(state: PlatformState): void {
  const view = state.view;
  if (!view || view.webContents.isDestroyed()) return;
  const blocked = state.ownerWindow ? (visibilityBlockers.get(state.ownerWindow)?.size ?? 0) > 0 : true;
  view.setVisible(!state.offscreen && !blocked);
}

function handleGalleryImportLink(value: string): boolean {
  if (!isGalleryImportDeeplink(value)) return false;
  void runGalleryImport(value).catch((error: unknown) => {
    logger.error("web-assistant", "gallery-import-link-failed", { message: String(error) });
  });
  return true;
}

function registryKeyFor(platform: WebAssistantTargetId, customUrl?: string | null): string {
  return partitionSlugForTarget(platform, customUrl);
}

function partitionFor(platform: WebAssistantTargetId, customUrl?: string | null): string {
  return `persist:webassistant-${registryKeyFor(platform, customUrl)}`;
}

function resolveTargetUrl(platform: WebAssistantTargetId, customUrl: string | null | undefined): string {
  if (platform === WEB_ASSISTANT_CUSTOM_ID) {
    const trimmed = String(customUrl ?? "").trim();
    if (!trimmed) {
      throw new AppError("WEB_ASSISTANT_CUSTOM_URL_EMPTY", "自定义平台需要填写网址。");
    }
    return normalizeExternalUrl(/^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`);
  }
  const site = findWebAssistantSite(platform);
  if (site) {
    return site.url;
  }
  throw new AppError("WEB_ASSISTANT_SITE_NOT_FOUND", "网页助手站点不存在，请重新选择。");
}

function isAllowedPlatformUrl(_platform: WebAssistantTargetId, value: string): boolean {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:" && url.protocol !== "http:") {
      return false;
    }
    // 所有站点（平台、生图网站、自定义）都按嵌入式浏览器对待：允许任意 http(s)
    // 同窗导航。这些平台的登录流程都会跨域跳到 OAuth 域名（如 chatgpt →
    // auth.openai.com、m365 → login.microsoftonline.com）再跳回来；若只允许
    // 同 origin，登录页会被 will-navigate 拦到系统浏览器，cookie 落在浏览器
    // profile，应用侧永远登不上。放行后登录留在本 view 分区内，登录态才能回到软件。
    return true;
  } catch {
    return false;
  }
}

function isGalleryPageUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.origin === new URL(WEB_ASSISTANT_GALLERY_URL).origin
      && !url.username && !url.password
      && !/^\/(?:api\/)?auth(?:\/|$)/i.test(url.pathname)
      && !/^#\/auth(?:\/|[?#]|$)/i.test(url.hash);
  } catch {
    return false;
  }
}

function restoreGalleryPage(
  state: PlatformState,
  platform: WebAssistantTargetId,
  reason: "authorization-expired" | "refresh" | "reopen",
): void {
  const view = state.view;
  if (!view || view.webContents.isDestroyed()) return;
  const previousUrl = state.currentUrl;
  const targetUrl = state.galleryReturnUrl;
  state.currentUrl = targetUrl;
  Promise.resolve(view.webContents.loadURL(targetUrl)).catch((error: unknown) => {
    if (state.currentUrl === targetUrl) state.currentUrl = previousUrl;
    logger.warn("web-assistant", "gallery-return-failed", {
      platform,
      url: sanitizeUrl(targetUrl),
      message: error instanceof Error ? error.message : String(error),
    });
  });
  logger.info("web-assistant", "gallery-authorization-returned", {
    platform,
    reason,
    url: sanitizeUrl(targetUrl),
  });
}

function sanitizeUrl(value: string): string {
  try {
    const url = new URL(value);
    return `${url.origin}${url.pathname}`;
  } catch {
    return "";
  }
}

function openExternalWebUrl(value: string): void {
  try {
    void shell.openExternal(normalizeExternalUrl(value));
  } catch {
    // Ignore non-web schemes from third-party pages.
  }
}

function ensureState(
  ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId,
  startUrl: string,
  customUrl?: string | null,
): PlatformState {
  const key = registryKeyFor(platform, customUrl);
  const existing = registry.get(key);
  if (existing && existing.view && !existing.view.webContents.isDestroyed()) {
    return existing;
  }

  if (existing?.view && existing.view.webContents.isDestroyed()) {
    registry.delete(key);
  }

  const partition = partitionFor(platform, customUrl);
  const view = new WebContentsView({
    webPreferences: {
      contextIsolation: true,
      nodeIntegration: false,
      partition,
      sandbox: true,
      spellcheck: true,
      // 主区可见的网页助手：用户直接操作，不靠后台 DOM 自动化；保持节流避免抢占资源。
      backgroundThrottling: true,
    },
  });

  const state: PlatformState = {
    view,
    platform,
    customUrl: customUrl ?? null,
    bounds: { ...fallbackBounds },
    ownerWindow,
    currentUrl: "",
    offscreen: true,
    preserveSession: false,
    galleryReturnUrl: WEB_ASSISTANT_GALLERY_URL,
  };

  ownerWindow.contentView.addChildView(view);
  if (!ownersWithCloseHandler.has(ownerWindow)) {
    ownersWithCloseHandler.add(ownerWindow);
    ownerWindow.once("closed", () => disposeWebAssistant(ownerWindow));
  }
  view.setBounds({ ...state.bounds, x: offscreenX });
  view.setVisible(false);
  view.setBorderRadius(8);
  view.setBackgroundColor("#ffffff");

  view.webContents.setWindowOpenHandler(({ url }) => {
    if (handleGalleryImportLink(url)) return { action: "deny" };
    if (isAllowedPlatformUrl(platform, url)) {
      void view.webContents.loadURL(url);
      return { action: "deny" };
    }
    openExternalWebUrl(url);
    return { action: "deny" };
  });

  view.webContents.on("will-navigate", (event, url) => {
    if (isGalleryImportDeeplink(url)) {
      event.preventDefault();
      handleGalleryImportLink(url);
      return;
    }
    if (isAllowedPlatformUrl(platform, url)) {
      return;
    }
    event.preventDefault();
    openExternalWebUrl(url);
  });

  const rememberNavigation = (_event: unknown, url: string, isMainFrame = true) => {
    if (!isMainFrame || !isAllowedPlatformUrl(platform, url)) return;
    state.currentUrl = url;
    if (state.preserveSession && isGalleryPageUrl(url)) state.galleryReturnUrl = url;
  };
  view.webContents.on("did-navigate", (_event, url, httpResponseCode) => {
    rememberNavigation(_event, url);
    publishNavigationState(state);
    // A consumed Identity interaction is terminal. Return to Gallery without
    // resubmitting its form or replaying an authorization code.
    if (state.preserveSession && httpResponseCode === 410
      && isAllowedPlatformUrl(platform, url) && !isGalleryPageUrl(url)
      && /^\/interaction\/[A-Za-z0-9_-]+(?:\/|$)/.test(new URL(url).pathname)) {
      restoreGalleryPage(state, platform, "authorization-expired");
    }
  });
  view.webContents.on("did-navigate-in-page", (_event, url, isMainFrame) => {
    rememberNavigation(_event, url, isMainFrame);
    publishNavigationState(state);
  });
  view.webContents.on("did-stop-loading", () => publishNavigationState(state));
  view.webContents.on("did-fail-load", (_event, _errorCode, _errorDescription, _validatedURL, isMainFrame) => {
    if (isMainFrame) publishNavigationState(state);
  });

  view.webContents.on("render-process-gone", (_event, details) => {
    logger.warn("web-assistant", "render-process-gone", {
      platform,
      reason: details.reason,
    });
  });

  void session.fromPartition(partition).clearHostResolverCache().catch(() => undefined);

  registry.set(key, state);
  logger.info("web-assistant", "view-created", { platform, partition, url: sanitizeUrl(startUrl) });
  return state;
}

function moveViewOffscreen(view: WebContentsView, state: PlatformState): void {
  state.offscreen = true;
  view.setBounds({ ...state.bounds, x: offscreenX });
  applyStateVisibility(state);
}

function restoreViewBounds(view: WebContentsView, state: PlatformState): void {
  state.offscreen = false;
  view.setBounds(state.bounds);
  applyStateVisibility(state);
}

export function prepareWebAssistant(
  ownerWindow: BrowserWindow,
  input: WebAssistantPrepareInput,
): { platform: WebAssistantTargetId; canGoBack: boolean } {
  const platform = input.platform;
  const targetUrl = resolveTargetUrl(platform, input.customUrl);
  const state = ensureState(ownerWindow, platform, targetUrl, input.customUrl);
  state.platform = platform;
  state.customUrl = input.customUrl ?? null;
  state.preserveSession ||= input.preserveSession === true && targetUrl === WEB_ASSISTANT_GALLERY_URL;

  const view = state.view;
  if (!view) {
    throw new AppError("WEB_ASSISTANT_VIEW_UNAVAILABLE", "网页助手视图未就绪，请重试。");
  }
  if (view.webContents.isDestroyed()) {
    registry.delete(registryKeyFor(platform, input.customUrl));
    throw new AppError("WEB_ASSISTANT_VIEW_DESTROYED", "网页助手视图已销毁，请重新打开。");
  }

  // Keep ordinary Gallery pages (and their scroll position), but never reopen or
  // reload a one-shot authorization/callback URL. loadURL uses the same partition
  // and preserves its cookies, so returning to Gallery also re-reads its session.
  if (state.preserveSession && state.currentUrl && !isGalleryPageUrl(state.currentUrl)) {
    restoreGalleryPage(state, platform, input.reload ? "refresh" : "reopen");
  } else if (input.reload) {
    if (!state.preserveSession || !state.currentUrl) state.currentUrl = targetUrl;
    Promise.resolve(view.webContents.reload()).catch((error: unknown) => {
      logger.warn("web-assistant", "reload-failed", {
        platform,
        url: sanitizeUrl(targetUrl),
        message: error instanceof Error ? error.message : String(error),
      });
    });
  } else if (!state.currentUrl || (!state.preserveSession && state.currentUrl !== targetUrl)) {
    state.currentUrl = targetUrl;
    Promise.resolve(view.webContents.loadURL(targetUrl)).catch((error: unknown) => {
      logger.warn("web-assistant", "load-url-failed", {
        platform,
        url: sanitizeUrl(targetUrl),
        message: error instanceof Error ? error.message : String(error),
      });
    });
  }

  logger.info("web-assistant", "prepared", {
    platform,
    url: sanitizeUrl(targetUrl),
  });

  return { platform, canGoBack: view.webContents.canGoBack() };
}

export function setWebAssistantBounds(
  _ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId | undefined,
  bounds: WebAssistantBounds,
  customUrl?: string | null,
): { updated: true } {
  if (!platform) {
    return { updated: true };
  }
  const state = registry.get(registryKeyFor(platform, customUrl));
  if (!state?.view || state.view.webContents.isDestroyed()) {
    return { updated: true };
  }
  const requestedBounds: Rectangle = {
    x: Math.round(bounds.x),
    y: Math.round(bounds.y),
    width: Math.max(1, Math.round(bounds.width)),
    height: Math.max(1, Math.round(bounds.height)),
  };
  const [contentWidth, contentHeight] = _ownerWindow.getContentSize();
  const next = constrainWindowContentBounds(
    { width: contentWidth, height: contentHeight },
    requestedBounds,
  );
  state.bounds = next;
  if (!state.offscreen) {
    state.view.setBounds(next);
  }
  return { updated: true };
}

export function showWebAssistant(
  _ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId | undefined,
  customUrl?: string | null,
): { visible: true } {
  if (!platform) {
    return { visible: true };
  }
  const targetKey = registryKeyFor(platform, customUrl);
  const state = registry.get(targetKey);
  if (!state?.view || state.ownerWindow !== _ownerWindow || state.view.webContents.isDestroyed()) {
    return { visible: true };
  }
  // One active native page plus one suspended Gallery session. The retained SPA
  // preserves its route, scroll and dialog state without loading the homepage.
  for (const [entryKey, other] of [...registry.entries()]) {
    if (entryKey === targetKey || other.ownerWindow !== _ownerWindow) continue;
    if (other.preserveSession && !state.preserveSession && other.view && !other.view.webContents.isDestroyed()) {
      moveViewOffscreen(other.view, other);
    } else {
      disposePlatform(entryKey);
    }
  }
  restoreViewBounds(state.view, state);
  return { visible: true };
}

export async function quickLoginGallery(ownerWindow: BrowserWindow): Promise<{ loggedIn: true }> {
  const state = registry.get(registryKeyFor(WEB_ASSISTANT_CUSTOM_ID, WEB_ASSISTANT_GALLERY_URL));
  const view = state?.view;
  if (!state || state.ownerWindow !== ownerWindow || !state.preserveSession || !view || view.webContents.isDestroyed()) {
    throw new AppError("GALLERY_VIEW_UNAVAILABLE", "画廊尚未就绪，请稍后重试。");
  }

  const credential = await getCurrentGalleryAccessToken();
  if (!credential.isCurrent()) {
    throw new AppError("GALLERY_AUTH_REQUIRED", "当前素言账号已变化，请重新登录后重试。");
  }

  const galleryOrigin = new URL(WEB_ASSISTANT_GALLERY_URL).origin;
  const savedPage = new URL(state.galleryReturnUrl, galleryOrigin);
  const returnPageUrl = savedPage.origin === galleryOrigin ? savedPage.href : WEB_ASSISTANT_GALLERY_URL;
  const requestBody = Buffer.from("{}", "utf8");
  const loginUrl = new URL("/api/v1/desktop/auth/session", galleryOrigin).href;
  state.currentUrl = loginUrl;

  try {
    await view.webContents.loadURL(loginUrl, {
      postData: [{ type: "rawData", bytes: requestBody }],
      extraHeaders: [
        `Authorization: Bearer ${credential.accessToken}`,
        "Content-Type: application/json",
        "Accept: application/json",
        "Cache-Control: no-store",
      ].join("\r\n") + "\r\n",
    });

    const responseText = await view.webContents.executeJavaScript("document.body.innerText", true);
    let responsePayload: unknown;
    try {
      responsePayload = JSON.parse(String(responseText));
    } catch {
      throw new AppError("GALLERY_QUICK_LOGIN_FAILED", "画廊快捷登录响应无效。");
    }
    const response = responsePayload && typeof responsePayload === "object"
      ? responsePayload as { ok?: unknown; data?: { loggedIn?: unknown } }
      : null;
    if (response?.ok !== true || response.data?.loggedIn !== true) {
      throw new AppError("GALLERY_QUICK_LOGIN_FAILED", "画廊快捷登录未完成，请检查账号状态后重试。");
    }

    state.currentUrl = returnPageUrl;
    await view.webContents.loadURL(returnPageUrl);
  } catch {
    state.currentUrl = returnPageUrl;
    void view.webContents.loadURL(returnPageUrl).catch(() => undefined);
    logger.warn("web-assistant", "gallery-quick-login-failed", { code: "GALLERY_QUICK_LOGIN_FAILED" });
    throw new AppError("GALLERY_QUICK_LOGIN_FAILED", "画廊快捷登录失败，请重试。");
  }

  const finalUrl = view.webContents.getURL();
  if (!isGalleryPageUrl(finalUrl)) {
    logger.warn("web-assistant", "gallery-quick-login-failed", { code: "GALLERY_QUICK_LOGIN_FAILED" });
    throw new AppError("GALLERY_QUICK_LOGIN_FAILED", "画廊快捷登录未完成，请检查登录状态后重试。");
  }
  state.currentUrl = finalUrl;
  state.galleryReturnUrl = finalUrl;
  publishNavigationState(state);
  return { loggedIn: true };
}

export function goBackWebAssistant(
  ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId | undefined,
  customUrl?: string | null,
): { navigated: boolean; canGoBack: boolean } {
  if (!platform) return { navigated: false, canGoBack: false };
  const state = registry.get(registryKeyFor(platform, customUrl));
  const view = state?.view;
  if (!state || state.ownerWindow !== ownerWindow || !view || view.webContents.isDestroyed()) {
    return { navigated: false, canGoBack: false };
  }
  if (!view.webContents.canGoBack()) return { navigated: false, canGoBack: false };
  view.webContents.goBack();
  return { navigated: true, canGoBack: false };
}

export function setWebAssistantVisibility(
  ownerWindow: BrowserWindow,
  visible: boolean,
  scope: WebAssistantVisibilityScope = "content",
): { visible: boolean } {
  const blockers = visibilityBlockers.get(ownerWindow) ?? new Set<WebAssistantVisibilityScope>();
  if (visible) blockers.delete(scope); else blockers.add(scope);
  visibilityBlockers.set(ownerWindow, blockers);
  for (const state of registry.values()) {
    if (state.ownerWindow === ownerWindow) applyStateVisibility(state);
  }
  return { visible: blockers.size === 0 };
}

/**
 * 截取当前网页视图的可见画面，供渲染层在目录浮层下垫底。
 *
 * 原生 WebContentsView 永远渲染在 DOM 之上，目录面板（DOM 浮层）无法盖住网页；
 * 旧实现只能在目录打开时把网页视图整体隐藏，导致「网页块消失」。这里在隐藏前
 * 先截一帧，隐藏视图后用这张截图在 DOM 里撑住网页块区域，目录浮层就"浮在网页
 * 块上面"。返回 JPEG data URL（截图为临时垫底，JPEG 比 PNG 小一个数量级）。
 */
export async function captureWebAssistant(
  _ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId | undefined,
  customUrl?: string | null,
): Promise<{ dataUrl: string; width: number; height: number }> {
  if (!platform) {
    throw new AppError("WEB_ASSISTANT_VIEW_UNAVAILABLE", "网页助手视图未就绪。");
  }
  const state = registry.get(registryKeyFor(platform, customUrl));
  const view = state?.view;
  if (!view || view.webContents.isDestroyed()) {
    throw new AppError("WEB_ASSISTANT_VIEW_UNAVAILABLE", "网页助手视图未就绪，请重试。");
  }
  const image = await view.webContents.capturePage(undefined, { stayHidden: true });
  if (image.isEmpty()) {
    throw new AppError("WEB_ASSISTANT_CAPTURE_EMPTY", "网页截图失败，请重试。");
  }
  const { width, height } = image.getSize();
  return { dataUrl: `data:image/jpeg;base64,${image.toJPEG(82).toString("base64")}`, width, height };
}

/**
 * 保存当前网页：截取可见画面 + 读取文本框内容，并写入素材库。
 *
 * 供「网页助手」顶部的保存按钮使用（适配带 #prompt 文本框的站点）。
 * 设备素颜不使用 importReceiver 桥：截图的 data URL 直接从主进程写入素材库，
 * 提示词作为 fallbackDraft 落盘，与 AI 生成/拖拽导入的落盘路径完全一致。
 */
export async function importWebAssistantCapture(
  ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId | undefined,
  options: { title?: string | null; prompt?: string | null; customUrl?: string | null } | null,
): Promise<{ result: ImportImageBuffersResult }> {
  const { dataUrl } = await captureWebAssistant(ownerWindow, platform, options?.customUrl);
  const buffer = Buffer.from(dataUrl.split(",")[1] ?? "", "base64");
  const prompt = options?.prompt?.trim() || "";
  const images = [
    {
      name: `web-assistant-capture-${Date.now()}.png`,
      data: new Uint8Array(buffer),
    },
  ];
  const fallbackDraft = prompt
    ? {
        title: options?.title?.trim() || "网页助手截图",
        prompt,
        negativePrompt: "",
        tags: [],
        generationMethod: null,
        sourceUrl: null,
        sourceImageUrl: null,
        authorName: null,
        authorUrl: null,
        authorAvatarUrl: null,
      }
    : undefined;
  const result = await importImageBuffers(images, { fallbackDraft });
  return { result };
}

export async function executeWebAssistantScript(
  _ownerWindow: BrowserWindow,
  platform: WebAssistantTargetId | undefined,
  script: string,
  customUrl?: string | null,
): Promise<{ value: unknown }> {
  if (!platform) {
    throw new AppError("WEB_ASSISTANT_VIEW_UNAVAILABLE", "网页助手视图未就绪。");
  }
  const state = registry.get(registryKeyFor(platform, customUrl));
  const view = state?.view;
  if (!view || view.webContents.isDestroyed()) {
    throw new AppError("WEB_ASSISTANT_VIEW_UNAVAILABLE", "网页助手视图未就绪，请重试。");
  }
  const value = await view.webContents.executeJavaScript(script, true);
  return { value };
}

export function hideWebAssistant(
  ownerWindow: BrowserWindow,
  platform?: WebAssistantTargetId,
  customUrl?: string | null,
): { visible: false } {
  const targetKey = platform ? registryKeyFor(platform, customUrl) : null;
  for (const [entryKey, state] of [...registry.entries()]) {
    if (state.ownerWindow !== ownerWindow || (targetKey && entryKey !== targetKey)) continue;
    if (state.preserveSession && state.view && !state.view.webContents.isDestroyed()) {
      moveViewOffscreen(state.view, state);
    } else {
      disposePlatform(entryKey);
    }
  }
  return { visible: false };
}

export function disposeWebAssistant(ownerWindow: BrowserWindow): { disposed: true } {
  visibilityBlockers.delete(ownerWindow);
  for (const [entryKey, state] of [...registry.entries()]) {
    if (state.ownerWindow === ownerWindow) {
      disposePlatform(entryKey);
    }
  }
  return { disposed: true };
}

function disposePlatform(entryKey: string): void {
  const state = registry.get(entryKey);
  if (!state) {
    return;
  }
  const view = state.view;
  const ownerWindow = state.ownerWindow;
  if (view && ownerWindow && !ownerWindow.isDestroyed()) {
    try {
      ownerWindow.contentView.removeChildView(view);
    } catch {
      // ignore
    }
  }
  if (view && !view.webContents.isDestroyed()) {
    view.webContents.close({ waitForBeforeUnload: false });
  }
  registry.delete(entryKey);
  logger.info("web-assistant", "view-disposed", { platform: entryKey });
}

export function __webAssistantRegistrySizeForTest(): number {
  return registry.size;
}
