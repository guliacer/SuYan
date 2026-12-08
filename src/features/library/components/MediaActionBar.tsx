import { useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import {
  ChevronDown,
  Clipboard,
  Copy,
  Download,
  Eye,
  EyeOff,
  Heart,
  ImagePlus,
  Loader2,
  Minimize2,
  Send,
  Share2,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { AnchoredPopover } from "@/components/ui/AnchoredPopover";
import { ConfirmBubble } from "@/components/ui/ConfirmBubble";
import { IconTooltipButton } from "@/components/ui/IconTooltipButton";
import { MenuDivider, MenuItem } from "@/components/ui/MenuItem";
import { useLocale } from "@/components/LocaleProvider";
import { useAccountStore } from "../../account/store/useAccountStore";
import { useLibraryStore } from "../store/useLibraryStore";
import { getPromptImageGroupKey } from "../utils/promptImageGroups";
import { isAudioMediaFile, isVideoMediaFile } from "../utils/mediaFileTypes";
import { toPromptGroupIdentity, type PromptCardData } from "../utils/promptFilters";
import { AuthorChip, AuthorEditForm, formatFileSize } from "./PromptDetailDialog";
import { SyncWorksDialog } from "./SyncWorksDialog";

/**
 * 素材悬浮操作栏（单行：作者栏 + 常驻高频按钮 + 三个收纳菜单）。
 *
 * 布局契约（v0.4.5 起）：
 * `[AuthorChip] ……弹性留白…… [显示图像] [导入▾] [图像工具▾] [复制] [导出▾] │ [♡] [分享] │ [缩略图] [沉浸]`
 * - 单行，禁止换行；作者栏左对齐，其余功能组靠 `ml-auto` 推到行尾，中间留白承担呼吸感。
 * - 「高频露出，中低频收纳」：传送到画布 / 去超分 / 适应窗口 / 旋转 / 镜像 / 删除收进「图像工具」，
 *   导入两路入口收进「导入」，导出与压缩收进「导出」。删除只存在于菜单底部，并且是红色危险项。
 * - 不显示缩放百分比；滚轮缩放的实现留在 LibraryMediaViewer，不占工具栏。
 *
 * 插槽契约：
 * - `imageToolBarButtons`：工具栏位（缩略图开关、沉浸），由查看器注入，位于胶囊栏最右。
 * - `imageToolMenuItems`：图像工具菜单内的视图项（适应窗口 / 旋转 / 镜像），同样由查看器注入。
 */
export type MediaActionBarProps = {
  item: PromptCardData;
  isBusy: boolean;
  isSendingToUpscale: boolean;
  isImageLiked: boolean;
  isCurrentMediaVideo: boolean;
  canReveal: boolean;
  isImageRevealed: boolean;
  onToggleReveal: () => void;
  onCopyImage: () => Promise<void>;
  onExportImage: () => void;
  onPushToCanvas: (prompt: string, negativePrompt: string) => void;
  onSendToUpscale: () => void;
  onImportImages: () => void;
  onImportClipboardImage: () => void;
  onToggleImageLike: () => void;
  onDelete: () => void;
  onSaveAuthor: (name: string, url: string) => Promise<void>;
  onShareGroup?: () => void;
  imageCount?: number;
  /** 工具栏位插槽：缩略图开关、沉浸，位于胶囊栏最右。 */
  imageToolBarButtons?: ReactNode;
  /** 图像工具菜单内的视图项：适应窗口 / 旋转 / 水平镜像 / 垂直镜像。 */
  imageToolMenuItems?: ReactNode;
  /** 容器定位类名（absolute bottom-6 等）。 */
  className?: string;
  /** Show actual controls during a feature guide, independent of hover. */
  forceVisible?: boolean;
};

type OpenMenu = "import" | "tools" | "export" | null;

const largeImageThreshold = 5 * 1024 * 1024;

/** 分类之间的细分隔线，让不同浅色的功能组更易区分。 */
function ActionDivider() {
  return <span aria-hidden="true" className="mx-0.5 h-5 w-px shrink-0 bg-border/80" />;
}

/** 菜单项键盘导航：↑↓ 循环、Home/End 跳首尾，全部在可用项内进行。 */
function moveMenuFocus(event: ReactKeyboardEvent<HTMLDivElement>) {
  const { key } = event;
  if (key !== "ArrowDown" && key !== "ArrowUp" && key !== "Home" && key !== "End") return;
  const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not([disabled])'));
  if (items.length === 0) return;
  event.preventDefault();
  const active = document.activeElement as HTMLButtonElement | null;
  const index = active ? items.indexOf(active) : -1;
  let next: number;
  if (key === "Home") next = 0;
  else if (key === "End") next = items.length - 1;
  else if (key === "ArrowDown") next = index < 0 ? 0 : (index + 1) % items.length;
  else next = index < 0 ? items.length - 1 : (index - 1 + items.length) % items.length;
  items[next]?.focus();
}

export function MediaActionBar({
  item,
  isBusy,
  isSendingToUpscale,
  isImageLiked,
  isCurrentMediaVideo,
  canReveal,
  isImageRevealed,
  onToggleReveal,
  onCopyImage,
  onExportImage,
  onPushToCanvas,
  onSendToUpscale,
  onImportImages,
  onImportClipboardImage,
  onToggleImageLike,
  onDelete,
  onSaveAuthor,
  onShareGroup,
  imageCount = 1,
  imageToolBarButtons,
  imageToolMenuItems,
  className = "",
  forceVisible = false,
}: MediaActionBarProps) {
  const { t } = useLocale();
  const accountUser = useAccountStore((state) => state.user);
  const libraryItems = useLibraryStore((state) => state.items);
  const compressImages = useLibraryStore((state) => state.compressImages);
  const showStatusMessage = useLibraryStore((state) => state.showStatusMessage);

  const [isAuthorHidden, setIsAuthorHidden] = useState(false);
  const [isAuthorEditing, setIsAuthorEditing] = useState(false);
  const [authorNameDraft, setAuthorNameDraft] = useState(item.author ?? "");
  const [authorUrlDraft, setAuthorUrlDraft] = useState(item.authorUrl ?? "");
  const [syncWorkOpen, setSyncWorkOpen] = useState(false);
  const [isDeleteConfirmOpen, setIsDeleteConfirmOpen] = useState(false);
  const [imageFileSize, setImageFileSize] = useState(0);
  const [isCompressingImage, setIsCompressingImage] = useState(false);
  const [compressFeedback, setCompressFeedback] = useState<{ originalSize: number; compressedSize: number } | null>(null);
  const [compressSettingsOpen, setCompressSettingsOpen] = useState(false);
  const [compressQuality, setCompressQuality] = useState(80);
  const [compressFormat, setCompressFormat] = useState<"keep" | "webp">("keep");
  const [compressMaxSide, setCompressMaxSide] = useState(0);
  const [openMenu, setOpenMenu] = useState<OpenMenu>(null);
  const [isCopyingImage, setIsCopyingImage] = useState(false);
  const copyPendingRef = useRef(false);

  const importAnchorRef = useRef<HTMLSpanElement | null>(null);
  const toolsAnchorRef = useRef<HTMLSpanElement | null>(null);
  const exportAnchorRef = useRef<HTMLSpanElement | null>(null);
  const deleteAnchorRef = useRef<HTMLSpanElement | null>(null);


  const shouldShowNsfwRevealAction = canReveal;
  const libraryItem = libraryItems.find(entry => entry.id === item.id);
  const isReadOnlyMedia = Boolean(libraryItem?.mediaStorage && libraryItem.mediaStorage !== "managed");
  const hasReadableMedia = Boolean(item.imageFileName) && item.mediaStatus !== "missing";
  const isImageMedia = hasReadableMedia && !isCurrentMediaVideo && !isAudioMediaFile(item.imageFileName);
  const isLargeImage = imageFileSize > largeImageThreshold && !isCurrentMediaVideo;
  /** 气泡/菜单/参数面板打开时把工具栏钉住可见，避免鼠标移入浮层后工具栏淡出闪烁。 */
  const isBarPinned = forceVisible || isDeleteConfirmOpen || compressSettingsOpen || openMenu !== null;

  const canCopy = !isBusy && !isCopyingImage && isImageMedia;
  const canExport = !isBusy && hasReadableMedia;
  const canCompress = !isBusy && isImageMedia && !isReadOnlyMedia && !isCompressingImage;
  const canPushToCanvas = !isBusy && isImageMedia;
  const canSendToUpscale = !isBusy && !isSendingToUpscale && isImageMedia;

  useEffect(() => {
    setIsAuthorHidden(false);
    setIsAuthorEditing(false);
    setAuthorNameDraft(item.author ?? "");
    setAuthorUrlDraft(item.authorUrl ?? "");
    setIsDeleteConfirmOpen(false);
    setCompressFeedback(null);
    setCompressSettingsOpen(false);
    setOpenMenu(null);
  }, [item.id, item.author, item.authorUrl]);

  useEffect(() => {
    if (!item.imageFileName || isVideoMediaFile(item.imageFileName)) {
      setImageFileSize(0);
      return;
    }
    let isCanceled = false;
    void window.suyanApi.getImageFileSize(item.imageFileName).then((result) => {
      if (!isCanceled && result.ok) setImageFileSize(result.data.size);
    });
    return () => {
      isCanceled = true;
    };
  }, [item.imageFileName, item.updatedAt]);

  useEffect(() => {
    if (!isDeleteConfirmOpen) return;
    function handlePointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (deleteAnchorRef.current?.contains(target)) return;
      const bubble = document.querySelector('[data-media-action-delete-bubble="true"]');
      if (bubble?.contains(target)) return;
      setIsDeleteConfirmOpen(false);
    }
    document.addEventListener("pointerdown", handlePointerDown);
    return () => document.removeEventListener("pointerdown", handlePointerDown);
  }, [isDeleteConfirmOpen]);

  /** 菜单打开后把焦点送进第一项，鼠标点击后也能直接接着用键盘操作。 */
  useEffect(() => {
    if (!openMenu) return;
    const timer = window.setTimeout(() => {
      const first = document.querySelector<HTMLButtonElement>(
        `[data-media-action-menu="${openMenu}"] [role="menuitem"]:not([disabled])`,
      );
      first?.focus();
    }, 60);
    return () => window.clearTimeout(timer);
  }, [openMenu]);

  function toggleMenu(next: Exclude<OpenMenu, null>) {
    // 三个浮层互斥：打开任一菜单前先收起删除确认气泡与压缩参数面板。
    setIsDeleteConfirmOpen(false);
    setCompressSettingsOpen(false);
    setOpenMenu((current) => (current === next ? null : next));
  }

  function closeMenu() {
    setOpenMenu(null);
  }

  function commitAuthor() {
    const nextAuthorName = authorNameDraft.trim() || null;
    const nextAuthorUrl = authorUrlDraft.trim() || null;
    setIsAuthorEditing(false);
    if (nextAuthorName === (item.author ?? null) && nextAuthorUrl === (item.authorUrl ?? null)) return;
    void onSaveAuthor(nextAuthorName ?? "", nextAuthorUrl ?? "");
  }

  function cancelAuthorEditing() {
    setAuthorNameDraft(item.author ?? "");
    setAuthorUrlDraft(item.authorUrl ?? "");
    setIsAuthorEditing(false);
  }

  async function handleCopyImage() {
    if (!canCopy || copyPendingRef.current) return;
    copyPendingRef.current = true;
    setIsCopyingImage(true);
    try {
      // The store reports success only after the clipboard IPC has completed.
      await onCopyImage();
    } catch {
      showStatusMessage({ type: "error", text: t("复制图片失败，请重试。") });
    } finally {
      copyPendingRef.current = false;
      setIsCopyingImage(false);
    }
  }

  async function handleCompressCurrentImage() {
    if (!canCompress) return;
    const originalSize = imageFileSize;
    setIsCompressingImage(true);
    setCompressFeedback(null);
    setCompressSettingsOpen(false);
    try {
      const result = await compressImages({
        quality: compressQuality,
        format: compressFormat,
        itemIds: [item.id],
        maxSide: compressMaxSide > 0 ? compressMaxSide : undefined,
      });
      if (result && result.processedCount > 0) {
        setCompressFeedback({ originalSize, compressedSize: result.totalCompressedBytes });
        const updatedItem = useLibraryStore.getState().items.find(entry => entry.id === item.id);
        if (updatedItem?.imageFileName) {
          const sizeResult = await window.suyanApi.getImageFileSize(updatedItem.imageFileName);
          if (sizeResult.ok) setImageFileSize(sizeResult.data.size);
        }
      } else if (result && result.failedItems.length > 0) {
        showStatusMessage({ type: "error", text: t("图像压缩失败，请重试。") });
      }
    } catch {
      showStatusMessage({ type: "error", text: t("图像压缩失败，请重试。") });
    } finally {
      setIsCompressingImage(false);
    }
  }

  const syncWorkItemIds = useMemo(() => {
    // Opening the viewer must not derive every library card for a closed dialog.
    if (!syncWorkOpen) return [];
    const groupKey = getPromptImageGroupKey(item);
    return libraryItems
      .filter((entry) => getPromptImageGroupKey(toPromptGroupIdentity(entry)) === groupKey)
      .map((entry) => entry.id);
  }, [syncWorkOpen, libraryItems, item]);

  const compressSettingsPanel = compressSettingsOpen ? (
    <AnchoredPopover
      anchorRef={exportAnchorRef}
      label={t("压缩参数")}
      width={240}
      onClose={() => setCompressSettingsOpen(false)}
    >
      <div className="mb-2 text-xs font-semibold text-foreground">{t("压缩参数")}</div>
      <div className="mb-3">
        <div className="mb-1 flex items-center justify-between text-xs text-muted">
          <span>{t("压缩质量")}</span>
          <span className="font-medium text-foreground">{compressQuality}</span>
        </div>
        <input
          className="h-1.5 w-full cursor-pointer appearance-none rounded-full bg-border"
          max={100}
          min={10}
          type="range"
          value={compressQuality}
          onChange={(event) => setCompressQuality(Number(event.target.value))}
        />
      </div>
      <div className="mb-3">
        <div className="mb-1 text-xs text-muted">{t("输出格式")}</div>
        <div className="flex gap-2">
          <button
            className={`flex-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
              compressFormat === "keep"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-panel text-muted hover:bg-primary-soft"
            }`}
            type="button"
            onClick={() => setCompressFormat("keep")}
          >
            {t("保持原格式")}
          </button>
          <button
            className={`flex-1 rounded-lg border px-2 py-1 text-xs transition-colors ${
              compressFormat === "webp"
                ? "border-primary bg-primary text-primary-foreground"
                : "border-border bg-panel text-muted hover:bg-primary-soft"
            }`}
            type="button"
            onClick={() => setCompressFormat("webp")}
          >
            WebP
          </button>
        </div>
      </div>
      <div className="mb-3">
        <div className="mb-1 text-xs text-muted">{t("尺寸限制")}</div>
        <div className="flex flex-wrap gap-1.5">
          {[
            { label: t("不限"), value: 0 },
            { label: "4096px", value: 4096 },
            { label: "2048px", value: 2048 },
            { label: "1024px", value: 1024 },
          ].map((opt) => (
            <button
              key={opt.value}
              className={`rounded-lg border px-2 py-1 text-xs transition-colors ${
                compressMaxSide === opt.value
                  ? "border-primary bg-primary text-primary-foreground"
                  : "border-border bg-panel text-muted hover:bg-primary-soft"
              }`}
              type="button"
              onClick={() => setCompressMaxSide(opt.value)}
            >
              {opt.label}
            </button>
          ))}
        </div>
      </div>
      <button
        className="w-full rounded-lg border border-primary bg-primary py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary-strong"
        disabled={!canCompress}
        type="button"
        onClick={() => void handleCompressCurrentImage()}
      >
        {t("开始压缩")}
      </button>
    </AnchoredPopover>
  ) : null;

  return (
    <div
      className={`group/image-actions z-20 flex min-h-10 shrink-0 items-end justify-center ${className}`}
      data-feature-guide="prompt-detail-media-actions"
    >
      <div
        className={`relative flex min-h-10 w-fit max-w-full min-w-0 flex-nowrap items-center gap-3 rounded-2xl border border-border bg-panel/85 px-3 py-1.5 shadow-elevated backdrop-blur transition-all duration-200 group-hover/image-actions:-translate-y-1 group-focus-within/image-actions:-translate-y-1 ${
          isBarPinned ? "opacity-100" : "opacity-0 group-hover/image-actions:opacity-100 group-focus-within/image-actions:opacity-100"
        }`}
      >
        {compressFeedback ? (
          <span className="pointer-events-none absolute bottom-full left-2 mb-2 whitespace-nowrap rounded-full bg-primary/90 px-3 py-1 text-xs font-medium text-primary-foreground shadow-elevated">
            {formatFileSize(compressFeedback.originalSize)} → {formatFileSize(compressFeedback.compressedSize)}
          </span>
        ) : null}

        {/* 左：作者栏。编辑态整行切换为表单，其余按钮仍留在行内。 */}
        {isAuthorEditing ? (
          <AuthorEditForm
            authorNameDraft={authorNameDraft}
            authorUrlDraft={authorUrlDraft}
            onCancel={cancelAuthorEditing}
            onChangeName={setAuthorNameDraft}
            onChangeUrl={setAuthorUrlDraft}
            onSubmit={commitAuthor}
          />
        ) : item.author && !isAuthorHidden ? (
          <AuthorChip
            onSync={accountUser ? () => setSyncWorkOpen(true) : undefined}
            author={item.author}
            authorAvatarUrl={item.authorAvatarUrl}
            authorUrl={item.authorUrl}
            sourceUrl={item.sourceUrl}
            onEdit={() => (item.accountOwnerUid ? setSyncWorkOpen(true) : setIsAuthorEditing(true))}
            onHide={() => setIsAuthorHidden(true)}
          />
        ) : null}
        {syncWorkOpen ? <SyncWorksDialog itemIds={syncWorkItemIds} onClose={() => setSyncWorkOpen(false)} /> : null}

        {/* 右：常驻功能组，靠 ml-auto 推到行尾；组内紧凑，组间用分隔线。 */}
        <div className="flex min-w-0 shrink-0 items-center gap-1.5">
          {/* 显示图像：仅 NSFW 出现。非 NSFW 时保留 34px 不可见占位，防止翻页后按钮左移导致误点。 */}
          <span
            aria-hidden={!shouldShowNsfwRevealAction}
            className={`inline-flex ${shouldShowNsfwRevealAction ? "" : "invisible"}`}
          >
            <IconTooltipButton
              active={isImageRevealed}
              ariaLabel={isImageRevealed ? t("恢复模糊") : isCurrentMediaVideo ? t("显示视频") : t("显示图像")}
              disabled={!shouldShowNsfwRevealAction}
              icon={isImageRevealed ? <EyeOff size={14} /> : <Eye size={14} />}
              label={isImageRevealed ? t("恢复模糊") : isCurrentMediaVideo ? t("显示视频") : t("显示图像")}
              pressed={isImageRevealed}
              size="md"
              tone="fog"
              tooltipAlign="center"
              tooltipPlacement="below"
              variant="subtle"
              onClick={onToggleReveal}
            />
          </span>

          <span className="relative inline-flex" ref={importAnchorRef} tabIndex={-1}>
            <IconTooltipButton
              active={openMenu === "import"}
              aria-expanded={openMenu === "import"}
              aria-haspopup="menu"
              ariaLabel={t("导入")}
              disabled={isBusy}
              icon={<ImagePlus size={14} />}
              label={t("导入")}
              size="md"
              tone="sand"
              tooltipAlign="center"
              tooltipDisabled={openMenu !== null}
              tooltipPlacement="below"
              variant="subtle"
              onClick={() => toggleMenu("import")}
            />
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute bottom-0.5 right-0.5 text-muted/60" size={9} strokeWidth={3} />
          </span>

          <span className="relative inline-flex" ref={toolsAnchorRef} tabIndex={-1}>
            <IconTooltipButton
              active={openMenu === "tools"}
              aria-expanded={openMenu === "tools"}
              aria-haspopup="menu"
              ariaLabel={t("图像工具")}
              icon={<SlidersHorizontal size={14} />}
              label={t("图像工具")}
              size="md"
              tone="sage"
              tooltipAlign="center"
              tooltipDisabled={openMenu !== null}
              tooltipPlacement="below"
              variant="subtle"
              onClick={() => toggleMenu("tools")}
            />
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute bottom-0.5 right-0.5 text-muted/60" size={9} strokeWidth={3} />
          </span>

          <IconTooltipButton
            ariaLabel={t("传送到画布")}
            disabled={!canPushToCanvas}
            icon={<Send size={14} />}
            label={t("传送到画布")}
            size="md"
            tone="sage"
            tooltipAlign="center"
            tooltipPlacement="below"
            variant="subtle"
            onClick={() => onPushToCanvas(item.prompt, item.negativePrompt)}
          />

          <IconTooltipButton
            ariaLabel={t("复制图片到剪贴板")}
            disabled={!canCopy}
            icon={isCopyingImage ? <Loader2 className="animate-spin" size={14} /> : <Copy size={14} />}
            label={t("复制图片")}
            size="md"
            tone="mist"
            tooltipAlign="center"
            tooltipPlacement="below"
            variant="subtle"
            onClick={() => void handleCopyImage()}
          />

          <span className="relative inline-flex" ref={exportAnchorRef} tabIndex={-1}>
            <IconTooltipButton
              active={openMenu === "export"}
              aria-expanded={openMenu === "export"}
              aria-haspopup="menu"
              ariaLabel={t("导出")}
              disabled={!canExport}
              icon={<Download size={14} />}
              label={isLargeImage && imageFileSize > 0 ? `${t("导出")} · ${formatFileSize(imageFileSize)}` : t("导出")}
              size="md"
              tone="mist"
              tooltipAlign="center"
              tooltipDisabled={openMenu !== null}
              tooltipPlacement="below"
              variant="subtle"
              onClick={() => toggleMenu("export")}
            />
            <ChevronDown aria-hidden="true" className="pointer-events-none absolute bottom-0.5 right-0.5 text-muted/60" size={9} strokeWidth={3} />
            {isLargeImage ? (
              <span aria-hidden="true" className="pointer-events-none absolute right-0.5 top-0.5 size-1.5 rounded-full bg-warning" />
            ) : null}
          </span>

          <ActionDivider />

          <IconTooltipButton
            active={isImageLiked}
            ariaLabel={isImageLiked ? t("取消喜爱图片") : t("喜爱图片")}
            disabled={isBusy}
            icon={<Heart size={14} fill={isImageLiked ? "currentColor" : "none"} />}
            label={isImageLiked ? t("取消喜爱图片") : t("喜爱图片")}
            pressed={isImageLiked}
            size="md"
            tone="clay"
            tooltipAlign="center"
            tooltipPlacement="below"
            variant="subtle"
            onClick={onToggleImageLike}
          />
          <span className="relative inline-flex" ref={deleteAnchorRef} tabIndex={-1}>
            <IconTooltipButton
              ariaLabel={t("删除")}
              disabled={isBusy}
              icon={<Trash2 size={14} />}
              label={t("删除")}
              size="md"
              tooltipAlign="center"
              tooltipPlacement="below"
              variant="danger"
              onClick={() => setIsDeleteConfirmOpen(true)}
            />
            {isDeleteConfirmOpen ? (
              <AnchoredPopover anchorRef={deleteAnchorRef} compact label={t("删除这张效果图？")} width={288} onClose={() => setIsDeleteConfirmOpen(false)}>
              <div data-media-action-delete-bubble="true">
                <ConfirmBubble
                  className="relative! w-full! border-0! bg-transparent! p-1! shadow-none! backdrop-blur-none! [&>span]:hidden"
                  confirmLabel={t("确认删除")}
                  description={isReadOnlyMedia ? t("仅移除此素材的索引，原文件保持不变。") : t("将删除这张图和对应提示词，无法撤销。")}
                  icon={<Trash2 size={15} />}
                  isBusy={isBusy}
                  title={t("删除这张效果图？")}
                  onCancel={() => setIsDeleteConfirmOpen(false)}
                  onConfirm={() => {
                    setIsDeleteConfirmOpen(false);
                    onDelete();
                  }}
                />
              </div>
              </AnchoredPopover>
            ) : null}
          </span>

          {imageToolBarButtons ? (
            <>
              <ActionDivider />
              <div className="flex shrink-0 items-center gap-1.5">{imageToolBarButtons}</div>
            </>
          ) : null}
        </div>
      </div>

      {openMenu === "import" ? (
        <AnchoredPopover anchorRef={importAnchorRef} compact label={t("导入")} width={184} onClose={closeMenu}>
          <div data-media-action-menu="import" role="menu" aria-label={t("导入")} onClick={closeMenu} onKeyDown={moveMenuFocus}>
            <MenuItem
              disabled={isBusy}
              icon={<ImagePlus size={14} />}
              label={t("本地导入")}
              onSelect={() => {
                closeMenu();
                onImportImages();
              }}
            />
            <MenuItem
              disabled={isBusy}
              icon={<Clipboard size={14} />}
              label={t("剪贴板导入")}
              onSelect={() => {
                closeMenu();
                onImportClipboardImage();
              }}
            />
          </div>
        </AnchoredPopover>
      ) : null}

      {openMenu === "tools" ? (
        <AnchoredPopover anchorRef={toolsAnchorRef} compact label={t("图像工具")} width={228} onClose={closeMenu}>
          <div data-media-action-menu="tools" role="menu" aria-label={t("图像工具")} onClick={closeMenu} onKeyDown={moveMenuFocus}>
            <MenuItem
              disabled={!canSendToUpscale}
              icon={isSendingToUpscale ? <Loader2 className="animate-spin" size={14} /> : <Send size={14} />}
              label={isSendingToUpscale ? t("发送中…") : t("去超分")}
              onSelect={() => {
                closeMenu();
                onSendToUpscale();
              }}
            />
            {imageToolMenuItems ? (
              <>
                <MenuDivider />
                {imageToolMenuItems}
              </>
            ) : null}
          </div>
        </AnchoredPopover>
      ) : null}

      {openMenu === "export" ? (
        <AnchoredPopover anchorRef={exportAnchorRef} compact label={t("导出")} width={228} onClose={closeMenu}>
          <div data-media-action-menu="export" role="menu" aria-label={t("导出")} onClick={closeMenu} onKeyDown={moveMenuFocus}>
            <MenuItem
              disabled={!canExport}
              icon={<Download size={14} />}
              label={t("导出到本地")}
              onSelect={() => {
                closeMenu();
                onExportImage();
              }}
            />
            <MenuItem
              disabled={!canCompress}
              hint={isReadOnlyMedia ? t("只读") : t("右键设参数")}
              icon={isCompressingImage ? <Loader2 className="animate-spin" size={14} /> : <Minimize2 size={14} />}
              label={isCompressingImage ? t("压缩中…") : t("图像压缩")}
              onSelect={() => {
                closeMenu();
                void handleCompressCurrentImage();
              }}
              onContextMenu={(event) => {
                event.preventDefault();
                if (!canCompress) return;
                closeMenu();
                setCompressSettingsOpen(true);
              }}
            />
            {onShareGroup ? (
              <>
                <MenuDivider />
                <MenuItem
                  disabled={isBusy}
                  icon={<Share2 size={14} />}
                  label={imageCount > 1 ? t("分享本组（{count} 张）", { count: imageCount }) : t("分享")}
                  onSelect={() => {
                    closeMenu();
                    onShareGroup();
                  }}
                />
              </>
            ) : null}
          </div>
        </AnchoredPopover>
      ) : null}

      {compressSettingsPanel}
    </div>
  );
}
