import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CloudDownload, Copy, ExternalLink, FolderOpen, LoaderCircle, ScanSearch } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Capsule } from "@/components/ui/Capsule";
import type { AsrModelPaths } from "@/types/suyanApi";
import { useLibraryStore } from "../store/useLibraryStore";
import {
  copyBaiduExtractionCode,
  DEPENDENCY_DOWNLOAD_SOURCES,
  DEPENDENCY_SETUP_ITEMS,
  openDependencyDownload,
  type DependencyDownloadSourceId,
  type DependencySetupKind,
} from "../utils/dependencyDownloads";

type DependencySetupPanelProps = {
  isBusy: boolean;
  asrPaths: AsrModelPaths | null;
  asrInstalledCount?: number | null;
  onBusyChange: (busy: boolean) => void;
  onAsrModelsChanged: (installedCount: number) => void;
};

type SetupAction = DependencyDownloadSourceId | "copy-code" | "video" | "nsfw" | "check-sharp" | "open-cugan" | "scan-cugan" | "open-esrgan" | "scan-esrgan" | "open-asr" | "scan-asr";
type DependencyState = "checking" | "installed" | "missing" | "failed";

/** Six drive categories share one setup area; every desktop action uses preload. */
export function DependencySetupPanel({ isBusy, asrPaths, asrInstalledCount = null, onBusyChange, onAsrModelsChanged }: DependencySetupPanelProps) {
  const { t } = useLocale();
  const moduleState = useLibraryStore((state) => state.moduleState);
  const installModule = useLibraryStore((state) => state.installModule);
  const checkVideoRuntime = useLibraryStore((state) => state.checkVideoRuntime);
  const checkNsfwRuntime = useLibraryStore((state) => state.checkNsfwRuntime);
  const checkUpscaleRuntimes = useLibraryStore((state) => state.checkUpscaleRuntimes);
  const [upscalePath, setUpscalePath] = useState<string | null>(null);
  const [openedAsrPath, setOpenedAsrPath] = useState<string | null>(null);
  const [sharpState, setSharpState] = useState<DependencyState>("checking");
  const [activeAction, setActiveAction] = useState<SetupAction | null>(null);
  const [feedback, setFeedback] = useState<{ text: string; failed: boolean } | null>(null);
  const mounted = useRef(true);
  const actionInFlight = useRef(false);
  const sharpProbeRevision = useRef(0);

  const probeSharp = useCallback(async (announce = false) => {
    const revision = ++sharpProbeRevision.current;
    setSharpState("checking");
    try {
      const result = await window.suyanApi.checkModuleInstalled("image-runtime");
      if (!mounted.current || revision !== sharpProbeRevision.current) return;
      if (!result.ok) {
        setSharpState("failed");
        if (announce) setFeedback({ text: t(result.error.message), failed: true });
        return;
      }
      setSharpState(result.data.installed ? "installed" : "missing");
      if (announce) setFeedback({
        text: result.data.installed
          ? t("sharp 内置依赖检查通过。")
          : t("sharp 内置文件缺失，请重新解压或安装完整的素言程序文件。"),
        failed: !result.data.installed,
      });
    } catch {
      if (!mounted.current || revision !== sharpProbeRevision.current) return;
      setSharpState("failed");
      if (announce) setFeedback({ text: t("检查内置依赖失败，请重试。"), failed: true });
    }
  }, [t]);

  useEffect(() => {
    mounted.current = true;
    void probeSharp();
    void window.suyanApi.getUpscaleDropboxPath().then((result) => {
      if (!mounted.current) return;
      if (result.ok) setUpscalePath(result.data.dropboxDir);
      else setFeedback({ text: t(result.error.message), failed: true });
    }).catch(() => {
      if (mounted.current) setFeedback({ text: t("读取模型收件目录失败，请重试。"), failed: true });
    });
    const unsubscribe = window.suyanApi.onUpscaleDropboxChanged((result) => {
      if (!mounted.current) return;
      setUpscalePath(result.dropboxDir);
      void checkUpscaleRuntimes();
    });
    return () => { mounted.current = false; ++sharpProbeRevision.current; unsubscribe(); };
  }, [checkUpscaleRuntimes, probeSharp, t]);

  function showMessage(text: string, failed = false) {
    if (mounted.current) setFeedback({ text, failed });
  }

  async function run(action: SetupAction, failureMessage: string, task: () => Promise<void>) {
    if (isBusy || actionInFlight.current) return;
    actionInFlight.current = true;
    setActiveAction(action);
    setFeedback(null);
    onBusyChange(true);
    try { await task(); }
    catch { showMessage(t(failureMessage), true); }
    finally {
      actionInFlight.current = false;
      if (mounted.current) setActiveAction(null);
      onBusyChange(false);
    }
  }

  async function openDrive(source: DependencyDownloadSourceId) {
    const result = await openDependencyDownload(source);
    showMessage(result.ok ? t("已在浏览器打开{source}。", { source: t(DEPENDENCY_DOWNLOAD_SOURCES[source].label) }) : t(result.error.message), !result.ok);
  }

  async function importRuntime(moduleId: "video-runtime" | "nsfw-runtime") {
    const installed = await installModule(moduleId, { source: "local" });
    if (!installed) {
      const status = useLibraryStore.getState().statusMessage;
      if (status?.text) showMessage(t(status.text), status.type === "error");
      return;
    }
    const verified = moduleId === "video-runtime"
      ? await checkVideoRuntime({ force: true })
      : await checkNsfwRuntime();
    if (!verified) {
      showMessage(t("安装后的依赖检查未通过，请重新导入完整组件包。"), true);
      return;
    }
    showMessage(t("{label} 已安装并启用。", { label: moduleId === "video-runtime" ? "FFmpeg" : "NSFW" }));
  }

  async function openInbox(kind: "upscale" | "asr") {
    const result = kind === "upscale" ? await window.suyanApi.openUpscaleDropbox() : await window.suyanApi.asrOpenDropbox();
    if (!result.ok) { showMessage(t(result.error.message), true); return; }
    if (kind === "upscale") setUpscalePath(result.data.path);
    else setOpenedAsrPath(result.data.path);
    showMessage(t("已打开模型收件目录：{path}", { path: result.data.path }));
  }

  async function scanUpscale() {
    const result = await window.suyanApi.scanUpscaleDropbox();
    if (!result.ok) { showMessage(t(result.error.message), true); return; }
    setUpscalePath(result.data.dropboxDir);
    await checkUpscaleRuntimes();
    showMessage(t("超分扫描完成：新安装 {installed}，已安装 {already}，未识别 {rejected}。", {
      installed: result.data.installedCount, already: result.data.alreadyCount, rejected: result.data.rejectedCount,
    }), result.data.rejectedCount > 0);
  }

  async function scanAsr() {
    // asrModels 的真实 IPC 会先扫描并安装收件目录；无需关闭再打开设置页。
    const result = await window.suyanApi.asrModels();
    if (!result.ok) { showMessage(t(result.error.message), true); return; }
    setOpenedAsrPath(result.data.paths.dropboxDir);
    const count = result.data.models.filter((model) => model.installed).length;
    onAsrModelsChanged(count);
    showMessage(t("语音收件目录已扫描，当前可用模型：{count}。", { count }));
  }

  const disabled = isBusy || activeAction !== null;
  const speechPath = asrPaths?.dropboxDir ?? openedAsrPath;
  const actionIcon = (action: SetupAction, icon: ReactNode) => activeAction === action ? <LoaderCircle size={13} className="animate-spin" /> : icon;

  function itemStatus(kind: DependencySetupKind, moduleId: (typeof DEPENDENCY_SETUP_ITEMS)[number]["moduleId"]): { state: DependencyState; label: string } {
    if (kind === "sharp") {
      const labels = { checking: "检查中…", installed: "随应用内置", missing: "内置文件缺失", failed: "检查失败" };
      return { state: sharpState, label: t(labels[sharpState]) };
    }
    if (kind === "asr") {
      return asrInstalledCount === null
        ? { state: "checking", label: t("读取中…") }
        : asrInstalledCount > 0
          ? { state: "installed", label: t("已装 {count} 个模型", { count: asrInstalledCount }) }
          : { state: "missing", label: t("未安装模型") };
    }
    const entry = moduleId ? moduleState[moduleId] : null;
    return entry?.installed
      ? { state: "installed", label: t(entry.enabled ? "已安装" : "已停用") }
      : { state: "missing", label: t("未安装") };
  }

  return (
    <section data-feature-guide="dependency-manual-setup" className="grid min-w-0 gap-4 rounded-md border border-primary/25 bg-primary-soft/30 p-4">
      <div className="flex items-center gap-2.5">
        <CloudDownload className="size-4 shrink-0 text-primary" aria-hidden="true" />
        <h3 className="text-sm font-semibold text-foreground">{t("依赖下载与安装")}</h3>
      </div>
      <p className="text-xs leading-5 text-muted">{t("在线下载慢或失败时，从网盘下载，再在这里导入或打开对应收件目录。")}</p>
      <div data-dependency-downloads className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 border-b border-border/70 pb-3">
          <p className="text-xs font-medium text-foreground">{t("1. 下载依赖")}</p>
          <div className="flex flex-wrap items-center gap-2">
            {(["quark", "baidu"] as const).map((source) => (
              <Button key={source} size="sm" disabled={disabled} icon={actionIcon(source, <ExternalLink size={13} />)} title={DEPENDENCY_DOWNLOAD_SOURCES[source].url}
                onClick={() => void run(source, "打开网盘失败，请重试。", () => openDrive(source))}>
                {t(DEPENDENCY_DOWNLOAD_SOURCES[source].label)}
              </Button>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2 text-xs text-muted">
            <span>{t("百度提取码：")}<code className="select-all font-medium text-foreground">{DEPENDENCY_DOWNLOAD_SOURCES.baidu.extractionCode}</code></span>
            <Button size="sm" variant="ghost" disabled={disabled} icon={actionIcon("copy-code", <Copy size={13} />)} onClick={() => void run("copy-code", "复制提取码失败，请重试。", async () => {
              const result = await copyBaiduExtractionCode();
              showMessage(result.ok ? t("提取码已复制（{code}）。", { code: DEPENDENCY_DOWNLOAD_SOURCES.baidu.extractionCode }) : t(result.error.message), !result.ok);
            })}>{t("复制提取码")}</Button>
          </div>
      </div>
      <div data-dependency-installation className="grid min-w-0 gap-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-xs font-medium text-foreground">{t("2. 安装或放置文件")}</p>
          <span className="text-[11px] text-muted">{t("6 类依赖，与网盘目录对应")}</span>
        </div>
        <div data-dependency-grid className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-3">
          {DEPENDENCY_SETUP_ITEMS.map((item) => {
            const status = itemStatus(item.id, item.moduleId);
            const isUpscale = item.id === "real-cugan" || item.id === "real-esrgan";
            const openAction = item.id === "real-cugan" ? "open-cugan" : "open-esrgan";
            const scanAction = item.id === "real-cugan" ? "scan-cugan" : "scan-esrgan";
            const card = (
              <article key={item.id} data-dependency-kind={item.id} data-dependency-state={status.state}
                className="flex h-full min-w-0 flex-col gap-2 rounded-md border border-border/80 bg-panel/55 p-3">
                <div className="flex min-w-0 flex-wrap items-start justify-between gap-2">
                  <div className="flex min-w-0 items-start gap-2">
                    <span className="flex size-6 shrink-0 items-center justify-center rounded-md bg-primary-soft font-mono text-[11px] font-semibold text-primary" aria-hidden="true">{item.number}</span>
                    <h4 className="min-w-0 pt-0.5 text-[13px] font-semibold leading-5 text-foreground">{t(item.label)}</h4>
                  </div>
                  <Capsule size="sm" variant="outline" tone={status.state === "installed" ? "sage" : status.state === "checking" ? "stone" : "sand"}>{status.label}</Capsule>
                </div>
                <p className="break-all text-[11px] leading-4 text-muted">{t("网盘目录：")}{item.folder}</p>
                <p className="text-xs leading-5 text-muted">{t(item.description)}</p>
                <code className="break-all text-[10px] leading-4 text-muted/80">{t(item.formats)}</code>
                <div className="mt-auto flex flex-wrap items-center gap-2 pt-1">
                  {item.id === "ffmpeg" ? (
                    <Button size="sm" disabled={disabled} icon={actionIcon("video", <FolderOpen size={13} />)} onClick={() => void run("video", "离线导入失败，请重试。", () => importRuntime("video-runtime"))}>{activeAction === "video" ? t("安装中…") : t("导入 FFmpeg")}</Button>
                  ) : null}
                  {item.id === "sharp" ? (
                    <Button size="sm" disabled={disabled || sharpState === "checking"} icon={actionIcon("check-sharp", <ScanSearch size={13} />)} onClick={() => void run("check-sharp", "检查内置依赖失败，请重试。", () => probeSharp(true))}>{t("检查内置依赖")}</Button>
                  ) : null}
                  {item.id === "nsfw" ? (
                    <Button size="sm" disabled={disabled} icon={actionIcon("nsfw", <FolderOpen size={13} />)} onClick={() => void run("nsfw", "离线导入失败，请重试。", () => importRuntime("nsfw-runtime"))}>{activeAction === "nsfw" ? t("安装中…") : t("导入 NSFW")}</Button>
                  ) : null}
                  {isUpscale ? (
                    <>
                      <Button size="sm" disabled={disabled} icon={actionIcon(openAction, <FolderOpen size={13} />)} onClick={() => void run(openAction, "打开模型收件目录失败，请重试。", () => openInbox("upscale"))}>{t("打开超分目录")}</Button>
                      <Button size="sm" variant="ghost" disabled={disabled} icon={actionIcon(scanAction, <ScanSearch size={13} />)} onClick={() => void run(scanAction, "扫描收件目录失败，请重试。", scanUpscale)}>{activeAction === scanAction ? t("扫描中…") : t("扫描并安装")}</Button>
                    </>
                  ) : null}
                  {item.id === "asr" ? (
                    <>
                      <Button size="sm" disabled={disabled} icon={actionIcon("open-asr", <FolderOpen size={13} />)} onClick={() => void run("open-asr", "打开模型收件目录失败，请重试。", () => openInbox("asr"))}>{t("打开语音目录")}</Button>
                      <Button size="sm" variant="ghost" disabled={disabled} icon={actionIcon("scan-asr", <ScanSearch size={13} />)} onClick={() => void run("scan-asr", "扫描语音收件目录失败，请重试。", scanAsr)}>{activeAction === "scan-asr" ? t("扫描中…") : t("扫描并安装")}</Button>
                    </>
                  ) : null}
                </div>
              </article>
            );
            return item.id === "asr"
              ? <div key={item.id} data-feature-guide="asr-model-import" className="min-w-0">{card}</div>
              : card;
          })}
        </div>
      </div>
      <div className="grid min-w-0 grid-cols-[repeat(auto-fit,minmax(min(100%,20rem),1fr))] gap-3 rounded-md border border-border/60 bg-background/50 p-3">
        <div className="grid min-w-0 content-start gap-1">
          <p className="text-xs font-medium text-foreground">{t("超分模型")}</p>
          <p className="text-[11px] leading-4 text-muted">{t("Real-CUGAN / Real-ESRGAN 共用此目录，扫描会检查两类文件。")}</p>
          <p data-model-inbox="upscale" className="select-all break-all text-[11px] leading-4 text-muted" title={upscalePath ?? undefined}>{upscalePath ?? t("读取中…")}</p>
        </div>
        <div className="grid min-w-0 content-start gap-1">
          <p className="text-xs font-medium text-foreground">{t("语音模型")}</p>
          <p className="text-[11px] leading-4 text-muted">{t("语音模型使用独立收件目录，完整模型文件夹放在此处。")}</p>
          <p data-model-inbox="asr" className="select-all break-all text-[11px] leading-4 text-muted" title={speechPath ?? undefined}>{speechPath ?? t("读取中…")}</p>
          {asrPaths && asrPaths.componentsDirs.length > 1 ? <p className="break-all text-[11px] leading-4 text-muted">{t("模型也会从这些位置读取：")}{asrPaths.componentsDirs.join(" ; ")}</p> : null}
        </div>
      </div>
      {feedback ? <p role={feedback.failed ? "alert" : "status"} aria-live="polite" className={"rounded-md border border-border/70 bg-background/70 px-3 py-2 text-xs leading-5 " + (feedback.failed ? "text-warning" : "text-foreground")}>{feedback.text}</p> : null}
    </section>
  );
}
