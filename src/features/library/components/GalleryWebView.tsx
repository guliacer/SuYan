import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { AlertCircle, ArrowLeft, ExternalLink, Images, LoaderCircle, LogIn, RefreshCw } from "lucide-react";
import { IconTooltipButton } from "@/components/ui/IconTooltipButton";
import { useLocale } from "@/components/LocaleProvider";
import { WEB_ASSISTANT_GALLERY_URL, type WebAssistantBounds, type WebAssistantTargetId } from "../types/webAssistant";
import { useWebAssistantOverlay } from "../hooks/useWebAssistantOverlay";
import { useAccountStatus } from "@/features/account/store/useAccountStore";

export const GALLERY_RECOMMENDATIONS_URL = WEB_ASSISTANT_GALLERY_URL;

const galleryTargetId: WebAssistantTargetId = "自定义";

type GalleryWebViewProps = {
  isFeatureGuideOpen: boolean;
  isImportMenuOpen: boolean;
  isApplicationOverlayOpen?: boolean;
};

type GalleryLoadState = "loading" | "ready" | "error";
type GalleryQuickLoginState = "idle" | "pending" | "failed" | "succeeded";

function readBounds(element: HTMLDivElement): WebAssistantBounds | null {
  const rect = element.getBoundingClientRect();
  if (rect.width < 1 || rect.height < 1) return null;
  return { x: rect.left, y: rect.top, width: rect.width, height: rect.height };
}

export function GalleryWebView({ isFeatureGuideOpen, isImportMenuOpen, isApplicationOverlayOpen = false }: GalleryWebViewProps) {
  const { t } = useLocale();
  const [loadState, setLoadState] = useState<GalleryLoadState>("loading");
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [canGoBack, setCanGoBack] = useState(false);
  const [quickLoginState, setQuickLoginState] = useState<GalleryQuickLoginState>("idle");
  const accountStatus = useAccountStatus();
  const hostRef = useRef<HTMLDivElement | null>(null);
  const hasOverlay = isFeatureGuideOpen || isImportMenuOpen || isApplicationOverlayOpen;
  const webSnapshot = useWebAssistantOverlay(hasOverlay, galleryTargetId, GALLERY_RECOMMENDATIONS_URL);

  useEffect(() => window.suyanApi.onWebAssistantNavigationChanged((state) => {
    if (state.platform === galleryTargetId && state.customUrl === GALLERY_RECOMMENDATIONS_URL) {
      setCanGoBack(state.canGoBack);
    }
  }), []);

  const syncBounds = useCallback(async () => {
    const host = hostRef.current;
    const bounds = host ? readBounds(host) : null;
    if (!bounds) return;
    await window.suyanApi.setWebAssistantBounds({
      platform: galleryTargetId,
      customUrl: GALLERY_RECOMMENDATIONS_URL,
      bounds,
    });
  }, []);

  useLayoutEffect(() => {
    let disposed = false;
    const host = hostRef.current;
    if (!host) return;

    const openGallery = async () => {
      setLoadState("loading");
      setLoadError(null);
      const prepared = await window.suyanApi.prepareWebAssistant({
        platform: galleryTargetId,
        customUrl: GALLERY_RECOMMENDATIONS_URL,
        reload: reloadKey > 0,
        preserveSession: true,
      });
      if (disposed) return;
      if (!prepared.ok) throw new Error(prepared.error.message);
      setCanGoBack(prepared.data.canGoBack);
      await syncBounds();
      if (disposed) return;
      const shown = await window.suyanApi.showWebAssistant(galleryTargetId, GALLERY_RECOMMENDATIONS_URL);
      if (!shown.ok) throw new Error(shown.error.message);
      if (!disposed) setLoadState("ready");
    };

    const handleFailure = (error: unknown) => {
      if (disposed) return;
      setLoadState("error");
      setLoadError(error instanceof Error ? error.message : t("画廊加载失败，请重试。"));
    };

    const resizeObserver = new ResizeObserver(() => void syncBounds());
    resizeObserver.observe(host);
    window.addEventListener("resize", syncBounds);
    window.addEventListener("scroll", syncBounds, true);
    void openGallery().catch(handleFailure);

    return () => {
      disposed = true;
      resizeObserver.disconnect();
      window.removeEventListener("resize", syncBounds);
      window.removeEventListener("scroll", syncBounds, true);
      void window.suyanApi.hideWebAssistant(galleryTargetId, GALLERY_RECOMMENDATIONS_URL);
    };
  }, [reloadKey, syncBounds, t]);

  const handleRefresh = () => setReloadKey((value) => value + 1);
  const handleQuickLogin = async () => {
    setQuickLoginState("pending");
    try {
      const result = await window.suyanApi.quickLoginGallery();
      setQuickLoginState(result.ok ? "succeeded" : "failed");
    } catch {
      setQuickLoginState("failed");
    }
  };
  const handleGoBack = async () => {
    setCanGoBack(false);
    const result = await window.suyanApi.goBackWebAssistant(galleryTargetId, GALLERY_RECOMMENDATIONS_URL);
    if (result.ok && !result.data.navigated) setCanGoBack(result.data.canGoBack);
  };
  const handleOpenExternal = async () => {
    const result = await window.suyanApi.openExternalUrl(GALLERY_RECOMMENDATIONS_URL);
    if (!result.ok) {
      setLoadError(result.error.message);
      setLoadState("error");
    }
  };

  return (
    <div className="flex h-full min-h-0 w-full flex-col gap-2.5">
      <header
        data-feature-guide="gallery-recommendations"
        className="flex min-h-11 shrink-0 items-center gap-2 border-b border-border/75 pb-2"
      >
        <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-md bg-primary-soft text-primary">
          <Images size={16} />
        </span>
        <div className="min-w-0">
          <p className="truncate text-xs font-semibold text-foreground">{t("素言画廊")}</p>
          <p className={`truncate text-[10px] ${loadState === "error" || quickLoginState === "failed" ? "text-danger" : "text-muted"}`}>
            {quickLoginState === "pending"
              ? t("正在使用素言账号登录画廊")
              : quickLoginState === "failed"
                ? t("画廊快捷登录失败，请重试。")
                : quickLoginState === "succeeded"
                  ? t("已使用素言账号登录画廊")
                  : loadState === "loading" ? t("正在连接画廊") : loadState === "error" ? t("画廊加载失败") : t("已连接画廊")}
          </p>
        </div>
        <span className="hidden min-w-0 flex-1 truncate text-[11px] text-muted min-[720px]:block">
          {GALLERY_RECOMMENDATIONS_URL}
        </span>
        <div data-feature-guide="gallery-recommendations-actions" className="ml-auto flex shrink-0 items-center gap-1">
          {accountStatus === "authenticated" ? (
            <IconTooltipButton
              ariaLabel={t("使用素言账号登录画廊")}
              disabled={quickLoginState === "pending"}
              icon={quickLoginState === "pending" ? <LoaderCircle size={14} className="animate-spin" /> : <LogIn size={14} />}
              label={t("快捷登录画廊")}
              size="sm"
              tooltipPlacement="below"
              variant="ghost"
              onClick={() => void handleQuickLogin()}
            />
          ) : null}
          <IconTooltipButton
            ariaLabel={t("返回上一页")}
            disabled={!canGoBack}
            icon={<ArrowLeft size={14} />}
            label={t("返回上一页")}
            size="sm"
            tooltipPlacement="below"
            variant="ghost"
            onClick={() => void handleGoBack()}
          />
          <IconTooltipButton
            ariaLabel={t("刷新画廊")}
            disabled={loadState === "loading"}
            icon={<RefreshCw size={14} />}
            label={t("刷新画廊")}
            size="sm"
            tooltipPlacement="below"
            variant="ghost"
            onClick={handleRefresh}
          />
          <IconTooltipButton
            ariaLabel={t("在浏览器中打开画廊")}
            icon={<ExternalLink size={14} />}
            label={t("在浏览器中打开画廊")}
            size="sm"
            tooltipPlacement="below"
            variant="ghost"
            onClick={() => void handleOpenExternal()}
          />
        </div>
      </header>

      <div className="relative min-h-0 flex-1 overflow-hidden rounded-lg border border-border/80 bg-background">
        {webSnapshot ? (
          <img
            src={webSnapshot}
            alt=""
            aria-hidden="true"
            draggable={false}
            className="pointer-events-none absolute inset-0 z-0 h-full w-full select-none object-fill"
          />
        ) : null}
        <div
          data-feature-guide="gallery-recommendations-view"
          ref={hostRef}
          className="absolute inset-0"
        />
        {loadState === "loading" ? (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center bg-background/90 text-muted">
            <div className="flex items-center gap-2 text-xs">
              <LoaderCircle size={15} className="animate-spin" />
              {t("正在连接画廊")}
            </div>
          </div>
        ) : null}
        {loadState === "error" ? (
          <div className="absolute inset-0 z-20 flex items-center justify-center bg-background/95 p-6">
            <div className="flex max-w-sm flex-col items-center gap-3 text-center">
              <AlertCircle size={20} className="text-danger" />
              <div>
                <p className="text-sm font-semibold text-foreground">{t("画廊暂时无法打开")}</p>
                <p className="mt-1 text-xs leading-5 text-muted">{loadError ?? t("请检查网络连接后重试。")}</p>
              </div>
              <button
                type="button"
                onClick={handleRefresh}
                className="inline-flex h-8 items-center gap-1.5 rounded-md border border-border bg-panel px-3 text-xs font-semibold text-foreground transition-colors hover:bg-primary-soft"
              >
                <RefreshCw size={13} />
                {t("重试")}
              </button>
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}