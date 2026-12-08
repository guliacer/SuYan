import { useEffect, useState } from "react";
import { CircleHelp, ExternalLink, FolderOpen, RefreshCw } from "lucide-react";
import { AppDialog, DialogCloseButton } from "@/components/ui/AppDialog";
import { Button } from "@/components/ui/Button";
import type { AppUpdateCheckData, AppUpdatePreferences } from "@/types/suyanApi";
import { appVersion, suyanGithubReleasesUrl, suyanProjectWebsiteUrl } from "../../appVersion";
import { useLocale } from "@/components/LocaleProvider";
import { buildBaiduShareUrl } from "../../utils/updateDownloadLinks";
import { ReleaseNotesHistory } from "./ReleaseNotesHistory";

type AboutDialogProps = {
  onClose: () => void;
  onReplayFeatureGuides?: () => void;
  onUpdateAvailable?: (update: AppUpdateCheckData) => void;
};

export function AboutDialog({ onClose, onReplayFeatureGuides, onUpdateAvailable }: AboutDialogProps) {
  const { isEnglish, t } = useLocale();
  const [isCheckingUpdates, setIsCheckingUpdates] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] = useState<AppUpdateCheckData | null>(null);
  const [backupSources, setBackupSources] = useState<NonNullable<AppUpdateCheckData["backupSources"]> | null>(null);
  const [updateStatus, setUpdateStatus] = useState<string | null>(null);
  const [backupStatus, setBackupStatus] = useState<string | null>(null);
  const [updatePreferences, setUpdatePreferences] = useState<AppUpdatePreferences | null>(null);
  const [isRestoringVersionReminder, setIsRestoringVersionReminder] = useState(false);
  const displayedVersion = updateCheckResult?.currentVersion ?? appVersion;
  const latestRelease = updateCheckResult?.status === "update_available" && updateCheckResult.latestVersion
    ? { version: updateCheckResult.latestVersion, notes: updateCheckResult.releaseNotes ?? "" } : null;
  const updateStatusClassName =
    updateCheckResult?.status === "update_available"
      ? "text-primary"
      : updateCheckResult?.status === "network_error"
        ? "text-danger"
        : "text-muted";
  const baiduShareUrl = buildBaiduShareUrl(backupSources?.baidu.url ?? "", backupSources?.baidu.extractionCode);
  const isUpdateAvailable = updateCheckResult?.status === "update_available";

  useEffect(() => {
    let canceled = false;
    void window.suyanApi.readAppUpdatePreferences().then((result) => {
      if (!canceled && result.ok) {
        setUpdatePreferences(result.data);
      }
    });
    void window.suyanApi.readAppUpdateBackupSources().then((result) => {
      if (!canceled && result.ok) setBackupSources(result.data);
    }).catch(() => undefined);
    void window.suyanApi.checkForUpdates().then((result) => {
      if (canceled || !result.ok) return;
      setUpdateCheckResult(result.data);
      if (result.data.backupSources) setBackupSources(result.data.backupSources);
    }).catch(() => undefined);

    return () => {
      canceled = true;
    };
  }, []);

  const handleCheckUpdates = async () => {
    if (isCheckingUpdates) {
      return;
    }

    setIsCheckingUpdates(true);
    setUpdateStatus(t("正在检查更新..."));

    try {
      const result = await window.suyanApi.checkForUpdates();
      if (result.ok) {
        setUpdateCheckResult(result.data);
        if (result.data.backupSources) setBackupSources(result.data.backupSources);
        setUpdateStatus(result.data.status === "up_to_date" ? t("当前已是最新版本。") : result.data.message);
        if (result.data.status === "update_available") {
          onUpdateAvailable?.(result.data);
        }
      } else {
        setUpdateStatus(result.error.message);
      }
    } catch {
      setUpdateStatus(t("检查更新失败，请稍后重试。"));
    } finally {
      setIsCheckingUpdates(false);
    }
  };

  const handleRestoreVersionReminder = async () => {
    if (isRestoringVersionReminder) {
      return;
    }

    setIsRestoringVersionReminder(true);
    try {
      const current = updatePreferences ?? { automaticCheck: true, ignoredVersion: null };
      const result = await window.suyanApi.saveAppUpdatePreferences({
        ...current,
        automaticCheck: true,
        ignoredVersion: null,
      });
      if (result.ok) {
        setUpdatePreferences(result.data);
        setUpdateStatus(t("已恢复此版本的更新提醒。"));
      } else {
        setUpdateStatus(result.error.message);
      }
    } catch {
      setUpdateStatus(t("恢复自动检查失败，请稍后重试。"));
    } finally {
      setIsRestoringVersionReminder(false);
    }
  };

  const handleOpenUpdatePage = async () => {
    const result = await window.suyanApi.openExternalUrl(updateCheckResult?.releaseUrl ?? suyanGithubReleasesUrl);
    if (!result.ok) {
      setUpdateStatus(result.error.message);
    }
  };

  const handleOpenProjectIntroduction = async () => {
    const result = await window.suyanApi.openExternalUrl(suyanProjectWebsiteUrl);
    if (!result.ok) setUpdateStatus(result.error.message);
  };

  const handleOpenBackupSource = async (url: string) => {
    const result = await window.suyanApi.openExternalUrl(url);
    if (!result.ok) setUpdateStatus(result.error.message);
  };

  const handleOpenDataDirectory = async () => {
    setBackupStatus(null);

    try {
      const result = await window.suyanApi.openDataDirectory();
      if (!result.ok) {
        setBackupStatus(result.error.message);
      }
    } catch {
      setBackupStatus(t("无法打开数据目录，请手动定位软件安装目录下的 data 文件夹。"));
    }
  };

  return (
    <AppDialog
      overlayClassName="z-40 px-6 py-8"
      panelClassName="flex max-h-full w-full max-w-lg flex-col"
      titleId="about-dialog-title"
      onClose={onClose}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="text-lg font-semibold" id="about-dialog-title">
            {t("关于素言")}
          </h2>
        </div>
        <DialogCloseButton onClick={onClose} />
      </header>

      <div className="grid min-h-0 gap-4 overflow-y-auto px-5 py-4">
        <section data-feature-guide="about-version" className="grid gap-2 rounded-xl border border-border bg-background p-4">
          <div className="grid gap-2 text-sm">
            <InfoRow label={t("软件名称")} value={t("素言")} />
            <InfoRow label={t("版本")} value={displayedVersion} />
            <InfoRow label={t("软件描述")} value={t("本地 AI 提示词与图像素材管理工具")} />
          </div>
        </section>

        <section data-feature-guide="about-project" className="flex min-w-0 flex-wrap items-center justify-between gap-2 rounded-xl border border-border bg-background px-4 py-3">
          <div className="grid min-w-0 gap-1">
            <h3 className="text-sm font-semibold">{t("软件介绍网址")}</h3>
            <p className="break-all text-xs text-muted">{suyanProjectWebsiteUrl}</p>
          </div>
          <Button
            className="shrink-0 px-2.5 py-1.5 text-xs"
            icon={<ExternalLink size={13} />}
            onClick={() => void handleOpenProjectIntroduction()}
            size="sm"
            title={t("打开项目介绍网站")}
          >
            {t("访问网站")}
          </Button>
        </section>

        <section data-feature-guide="about-features" className="grid gap-3 rounded-xl border border-border bg-background p-4">
          <h3 className="text-sm font-semibold">{t("更新日志")}</h3>
          <ReleaseNotesHistory currentVersion={displayedVersion} latest={latestRelease} />
          {onReplayFeatureGuides ? (
            <Button
              className="min-h-8 w-fit justify-self-center px-2.5 py-1.5 text-xs"
              icon={<CircleHelp size={14} />}
              onClick={onReplayFeatureGuides}
              variant="ghost"
            >
              {t("重新查看功能引导")}
            </Button>
          ) : null}
        </section>

        <section data-feature-guide="about-update" className="grid gap-3 rounded-xl border border-border bg-background p-4">
          <h3 className="text-sm font-semibold">{t("更新与下载")}</h3>
          <div className="grid grid-cols-4 items-stretch gap-2">
            <Button
              className="min-h-10 min-w-0 w-full gap-1! px-1.5! py-2 text-xs!"
              title={t("检查更新")}
              disabled={isCheckingUpdates}
              icon={<RefreshCw className={isCheckingUpdates ? "animate-spin" : ""} size={13} />}
              maxWidth={false}
              onClick={() => void handleCheckUpdates()}
              size="sm"
            >
              {isCheckingUpdates ? t("检查中...") : t(isEnglish ? "检查" : "检查更新")}
            </Button>
            <Button
              className="min-h-10 min-w-0 w-full gap-1! px-1.5! py-2 text-xs!"
              icon={<ExternalLink size={13} />}
              maxWidth={false}
              title={t("打开发布页")}
              onClick={() => void handleOpenUpdatePage()}
              size="sm"
              variant={isUpdateAvailable ? "primary" : "secondary"}
            >
              {t("发布页")}
            </Button>
            <Button
              className="min-h-10 min-w-0 w-full gap-1! px-1.5! py-2 text-xs!"
              title={t("百度网盘")}
              disabled={!baiduShareUrl}
              icon={<ExternalLink size={13} />}
              maxWidth={false}
              onClick={() => void handleOpenBackupSource(baiduShareUrl)}
              size="sm"
              variant="secondary"
            >
              {t(isEnglish ? "百度" : "百度网盘")}
            </Button>
            <Button
              className="min-h-10 min-w-0 w-full gap-1! px-1.5! py-2 text-xs!"
              title={t("夸克网盘")}
              disabled={!backupSources?.quark.url}
              icon={<ExternalLink size={13} />}
              maxWidth={false}
              onClick={() => void handleOpenBackupSource(backupSources?.quark.url ?? "")}
              size="sm"
              variant="secondary"
            >
              {t(isEnglish ? "夸克" : "夸克网盘")}
            </Button>
          </div>
          {!backupSources ? <p className="text-center text-xs text-muted">{t("正在读取网盘地址...")}</p> : null}
          {backupSources && !backupSources.baidu.url && !backupSources.quark.url ? <p className="text-center text-xs text-muted">{t("网盘地址暂不可用。")}</p> : null}
          {updateStatus ? (
            <p className={`text-center text-sm leading-6 ${updateStatusClassName}`}>{updateStatus}</p>
          ) : null}
          {updatePreferences?.ignoredVersion ? (
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-panel px-3 py-2">
              <span className="text-xs text-muted">{t("已忽略 v{version}，后续版本仍会提醒。", { version: updatePreferences.ignoredVersion })}</span>
              <Button
                className="min-h-8 px-2.5 py-1.5 text-xs"
                disabled={isRestoringVersionReminder}
                onClick={() => void handleRestoreVersionReminder()}
                variant="ghost"
              >
                {isRestoringVersionReminder ? t("恢复中...") : t("恢复此版本提醒")}
              </Button>
            </div>
          ) : null}
          {isUpdateAvailable ? (
            <div className="grid gap-2 rounded-xl border border-danger/20 bg-danger-soft/40 p-3">
              <p className="text-sm font-semibold text-danger">{t("升级前请先备份数据")}</p>
              <Button
                className="min-h-8 w-fit px-2.5 py-1.5 text-xs"
                icon={<FolderOpen size={14} />}
                onClick={() => {
                  void handleOpenDataDirectory();
                }}
                variant="secondary"
              >
                {t("打开数据目录")}
              </Button>
              {backupStatus ? <p className="text-sm leading-6 text-danger">{backupStatus}</p> : null}
            </div>
          ) : null}
        </section>
      </div>
    </AppDialog>
  );
}

type InfoRowProps = {
  label: string;
  value: string;
};

function InfoRow({ label, value }: InfoRowProps) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] gap-3">
      <span className="text-muted">{label}</span>
      <span className="min-w-0 truncate text-foreground">{value}</span>
    </div>
  );
}
