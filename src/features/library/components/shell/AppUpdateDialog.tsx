import { useEffect, useState } from "react";
import { Check, Copy, Download, ExternalLink } from "lucide-react";
import { AppDialog, DialogCloseButton } from "@/components/ui/AppDialog";
import { Button } from "@/components/ui/Button";
import type { AppUpdateCheckData } from "@/types/suyanApi";
import { useLocale } from "@/components/LocaleProvider";
import { UPDATE_PACKAGE_OPTIONS } from "../../../../../electron/shared/updateDownloads";
import { buildBaiduShareUrl } from "../../utils/updateDownloadLinks";
import { ReleaseNotesHistory } from "./ReleaseNotesHistory";

type AppUpdateDialogProps = { update: AppUpdateCheckData; onClose: () => void };

export function AppUpdateDialog({ update, onClose }: AppUpdateDialogProps) {
  const { t } = useLocale();
  const [isBusy, setIsBusy] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [openedDownload, setOpenedDownload] = useState<string | null>(null);
  const [copiedExtractionCode, setCopiedExtractionCode] = useState("");
  const baiduSource = update.backupSources?.baidu;
  const baiduExtractionCode = baiduSource?.extractionCode;
  const baiduShareUrl = buildBaiduShareUrl(baiduSource?.url ?? "", baiduExtractionCode);
  const quarkSource = update.backupSources?.quark;
  const latestVersion = update.latestVersion ? "v" + update.latestVersion : t("新版本");

  useEffect(() => {
    if (!copiedExtractionCode) return;
    const timer = window.setTimeout(() => setCopiedExtractionCode(""), 1800);
    return () => window.clearTimeout(timer);
  }, [copiedExtractionCode]);

  function formatBytes(bytes: number): string {
    return bytes >= 1024 * 1024 * 1024 ? (bytes / (1024 * 1024 * 1024)).toFixed(2) + " GB" : (bytes / (1024 * 1024)).toFixed(1) + " MB";
  }

  async function openDownload(url: string, id: string) {
    if (!url || isBusy) return;
    setIsBusy(true);
    setErrorMessage(null);
    setOpenedDownload(null);
    try {
      const result = await window.suyanApi.openExternalUrl(url);
      if (result.ok) setOpenedDownload(id);
      else setErrorMessage(result.error.message || t("无法打开下载页面，请稍后重试。"));
    } catch {
      setErrorMessage(t("无法打开下载页面，请稍后重试。"));
    } finally { setIsBusy(false); }
  }
  async function openBackup(url: string) { await openDownload(url, "backup"); }

  async function copyExtractionCode(code: string) {
    if (!code) return;
    setCopiedExtractionCode("");
    setErrorMessage(null);
    try {
      const result = await window.suyanApi.writeClipboardText(code);
      if (result.ok) setCopiedExtractionCode(code);
      else setErrorMessage(t("复制提取码失败，请重试。"));
    } catch {
      setErrorMessage(t("复制提取码失败，请重试。"));
    }
  }

  async function savePreference(patch: { ignoredVersion: string | null }) {
    setIsBusy(true);
    setErrorMessage(null);

    try {
      const currentResult = await window.suyanApi.readAppUpdatePreferences();
      const current = currentResult.ok
        ? currentResult.data
        : { automaticCheck: true, ignoredVersion: null };
      const result = await window.suyanApi.saveAppUpdatePreferences({ ...current, ...patch, automaticCheck: true });
      if (!result.ok) {
        setErrorMessage(result.error.message || t("保存更新提醒设置失败，请稍后重试。"));
        return false;
      }

      return true;
    } catch {
      setErrorMessage(t("保存更新提醒设置失败，请稍后重试。"));
      return false;
    } finally {
      setIsBusy(false);
    }
  }

  return (
    <AppDialog overlayClassName="z-[70] px-4 py-8" panelClassName="flex max-h-full w-full max-w-lg flex-col" titleId="app-update-dialog-title" onClose={onClose}>
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex min-w-0 items-center gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><Download size={20} /></span>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold" id="app-update-dialog-title">{t("发现新版本")}</h2>
            <p className="mt-1 text-xs text-muted">{t("选择安装包或便携版，下载后自行安装。")}</p>
          </div>
        </div>
        <DialogCloseButton onClick={onClose} />
      </header>
      <div className="grid min-h-0 gap-3 overflow-y-auto px-5 py-4">
        <section className="grid gap-3 rounded-xl border border-border bg-background p-4">
          <div className="flex items-center justify-between gap-3">
            <div><p className="text-xs font-medium text-muted">{t("当前版本")}</p><p className="mt-1 text-sm font-semibold">v{update.currentVersion}</p></div>
            <span className="shrink-0 text-primary" aria-hidden="true">→</span>
            <div className="text-right"><p className="text-xs font-medium text-muted">{t("最新版本")}</p><p className="mt-1 inline-flex rounded-full bg-primary-soft px-3 py-1 text-sm font-semibold text-primary">{latestVersion}</p></div>
          </div>
          <p className="text-xs leading-5 text-muted">{t("可跳过中间版本，直接下载最新版本；不会自动安装或重启软件。")}</p>
          <div className="grid gap-2">
            <h3 className="text-xs font-semibold">{t("更新日志")}</h3>
            <ReleaseNotesHistory currentVersion={update.currentVersion} latest={update.latestVersion ? { version: update.latestVersion, notes: update.releaseNotes ?? "" } : null} />
          </div>
        </section>
        <section className="grid gap-2" aria-label={t("选择安装包")}>
          <h3 className="text-sm font-semibold">{t("选择安装包")}</h3>
          <div className="grid gap-2 sm:grid-cols-2">
            {UPDATE_PACKAGE_OPTIONS.map((option) => {
              const download = update.downloads?.find((item) => item.id === option.id);
              return (
                <div className="flex min-w-0 flex-col gap-2 rounded-xl border border-border bg-background p-3" key={option.id}>
                  <p className="text-sm font-semibold">{t(option.title)}</p>
                  <p className="flex-1 text-xs leading-5 text-muted">{t(option.description)}</p>
                  <p className="text-xs text-muted">{download ? formatBytes(download.bytes) : t("暂未提供下载直链")}</p>
                  <Button className="w-full" disabled={isBusy || !download} icon={openedDownload === option.id ? <Check size={14} /> : <Download size={14} />} maxWidth={false} onClick={() => { if (download) void openDownload(download.url, option.id); }} size="sm" variant="secondary">
                    {openedDownload === option.id ? t("再次打开下载") : t("下载此包")}
                  </Button>
                </div>
              );
            })}
          </div>
          {(update.downloads?.length ?? 0) < 2 ? <p className="text-xs leading-5 text-muted">{t("安装包暂无直链，可前往发布页或网盘选择下载。")}</p> : null}
          <p className="text-xs leading-5 text-muted">{t("两个安装包均不含可选依赖；下载后可在软件内「依赖下载与安装」按需安装 FFmpeg、超分、识别与语音等组件，也可从网盘导入离线依赖包。")}</p>
          <p className="text-xs leading-5 text-muted">{t("安装版选择原软件目录；便携版退出软件后解压到原目录，保留 data 和 logs 文件夹。")}</p>
        </section>
        {openedDownload ? <p className="rounded-lg bg-primary-soft px-3 py-2 text-xs leading-5 text-primary" role="status">{t("下载链接已打开，请在浏览器中完成下载后自行安装。")}</p> : null}
        {errorMessage ? <p className="rounded-lg border border-danger/20 bg-danger-soft/40 px-3 py-2 text-sm leading-6 text-danger" role="alert">{errorMessage}</p> : null}
        <div className="grid gap-2">
          <Button className="w-full" disabled={isBusy || !update.releaseUrl} icon={<ExternalLink size={16} />} maxWidth={false} onClick={() => { if (update.releaseUrl) void openDownload(update.releaseUrl, "release"); }} variant="ghost">{t("打开发布页")}</Button>
          {baiduSource?.url || quarkSource?.url ? (
            <section className="grid gap-2 rounded-xl border border-border bg-background p-3" aria-label={t("备用下载入口")}>
              <span className="text-xs font-semibold">{t("备用下载入口")}</span>
              <div className="flex flex-wrap items-center gap-2">
                {baiduSource?.url ? (
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <Button className="shrink-0" disabled={isBusy} icon={<ExternalLink size={13} />} onClick={() => void openBackup(baiduShareUrl)} size="sm" variant="secondary">
                      {t("百度网盘")}
                    </Button>
                    {baiduExtractionCode ? (
                      <div className="flex min-w-0 items-center gap-1.5 rounded-lg border border-border bg-panel py-1 pl-2.5 pr-1">
                        <span className="shrink-0 text-[11px] text-muted">{t("百度提取码：")}</span>
                        <code className="select-all truncate font-mono text-xs font-semibold text-foreground" title={baiduExtractionCode}>{baiduExtractionCode}</code>
                        <Button
                          aria-label={copiedExtractionCode === baiduExtractionCode ? t("已复制") : t("复制提取码")}
                          aria-live="polite"
                          className="shrink-0"
                          disabled={isBusy}
                          icon={copiedExtractionCode === baiduExtractionCode ? <Check size={13} /> : <Copy size={13} />}
                          onClick={() => void copyExtractionCode(baiduExtractionCode)}
                          size="sm"
                          variant="ghost"
                        >
                          {copiedExtractionCode === baiduExtractionCode ? t("已复制") : t("复制提取码")}
                        </Button>
                      </div>
                    ) : null}
                  </div>
                ) : null}
                {quarkSource?.url ? (
                  <Button className="shrink-0" disabled={isBusy} icon={<ExternalLink size={13} />} onClick={() => void openBackup(quarkSource.url)} size="sm" variant="secondary">
                    {t("夸克网盘")}
                  </Button>
                ) : null}
              </div>
            </section>
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <Button disabled={isBusy} onClick={onClose} variant="secondary">
              {t("下次提醒")}
            </Button>
            <Button
              disabled={isBusy || !update.latestVersion}
              onClick={() => {
                void savePreference({ ignoredVersion: update.latestVersion }).then((saved) => {
                  if (saved) onClose();
                });
              }}
              variant="ghost"
            >
              {t("忽略此版本")}
            </Button>
          </div>
          <p className="text-center text-xs leading-5 text-muted">
            {t("仅忽略 v{version}；后续版本仍会提醒。", { version: update.latestVersion ?? "" })}
          </p>
        </div>
      </div>
    </AppDialog>
  );
}
