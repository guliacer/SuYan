import { useState } from "react";
import { ExternalLink, ScrollText } from "lucide-react";
import { AppDialog, DialogCloseButton } from "@/components/ui/AppDialog";
import { Button } from "@/components/ui/Button";
import type { LogExportFormat, LogExportLevel, LogExportRange } from "@/types/suyanApi";
import { useLocale } from "@/components/LocaleProvider";

export type LogExportSelection = {
  minLevel: LogExportLevel;
  range: LogExportRange;
  format: LogExportFormat;
};

type LogExportDialogProps = {
  activeAction: "save" | "feedback" | "github" | null;
  onClose: () => void;
  onExport: (options: LogExportSelection) => void;
  onFeedback: (options: LogExportSelection) => void;
  onGithubFeedback: (options: LogExportSelection) => void;
  onRequestLogin: () => void;
  isAuthenticated: boolean;
  errorMessage?: string | null;
};

export function LogExportDialog({
  activeAction,
  onClose,
  onExport,
  onFeedback,
  onGithubFeedback,
  onRequestLogin,
  isAuthenticated,
  errorMessage,
}: LogExportDialogProps) {
  const { t } = useLocale();
  const [showLoginReminder, setShowLoginReminder] = useState(false);
  const [minLevel, setMinLevel] = useState<LogExportLevel>("ERROR");
  const [range, setRange] = useState<LogExportRange>("all");
  const [format, setFormat] = useState<LogExportFormat>("txt");
  const isExporting = activeAction !== null;
  const selection = { minLevel, range, format };

  return (
    <AppDialog
      overlayClassName="z-50 px-3 py-4 min-[640px]:px-6 min-[640px]:py-8"
      panelClassName="flex max-h-full w-full max-w-2xl flex-col"
      titleId="log-export-dialog-title"
      onClose={() => {
        if (!isExporting) {
          onClose();
        }
      }}
    >
      <header className="flex shrink-0 items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="min-w-0">
          <h2 className="flex items-center gap-2 text-lg font-semibold" id="log-export-dialog-title">
            <ScrollText className="text-primary" size={18} />
            {t("信息反馈")}
          </h2>
        </div>
        <DialogCloseButton
          onClick={() => {
            if (!isExporting) {
              onClose();
            }
          }}
        />
      </header>

      {showLoginReminder ? (
        <div className="grid gap-4 px-5 py-5">
          <div className="rounded-2xl border border-primary/20 bg-primary-soft/40 p-4">
            <p className="text-sm font-semibold text-foreground">{t("登录后更方便接收回复")}</p>
            <p className="mt-2 text-sm leading-6 text-muted">
              {t("登录后反馈会关联当前账户，管理员回复可在软件账户收件箱查看；也可以继续匿名反馈，并在此设备查看回复。")}
            </p>
          </div>
          {errorMessage ? <p className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger" role="alert">{errorMessage}</p> : null}
          <div className="flex flex-wrap justify-end gap-2">
            <Button disabled={isExporting} variant="ghost" onClick={() => setShowLoginReminder(false)}>{t("返回")}</Button>
            <Button disabled={isExporting} onClick={onRequestLogin}>{t("先去登录")}</Button>
            <Button disabled={isExporting} icon={<ExternalLink size={14} />} variant="primary" onClick={() => onFeedback(selection)}>
              {activeAction === "feedback" ? t("正在准备反馈...") : t("继续匿名反馈")}
            </Button>
          </div>
        </div>
      ) : (
      <>
      <div className="grid gap-4 overflow-y-auto px-5 py-4">
        <div className="rounded-xl border border-border bg-background p-3 text-sm leading-6 text-muted">
          {t("默认筛选错误日志。反馈时会自动附上按下方条件筛选的日志；网页支持文字和图片反馈。")}
        </div>
        {errorMessage ? <p className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger" role="alert">{errorMessage}</p> : null}

        <fieldset data-feature-guide="log-level-filter" className="grid gap-2">
          <legend className="text-sm font-semibold text-foreground">{t("日志级别")}</legend>
          <div className="grid grid-cols-2 gap-2 min-[520px]:grid-cols-4">
            {(
              [
                ["ERROR", "错误及以上"],
                ["WARN", "警告及以上"],
                ["INFO", "信息及以上"],
                ["DEBUG", "全部调试"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                className={`rounded-xl border px-3 py-2 text-left text-sm transition ${
                  minLevel === value
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-panel text-muted hover:border-primary/40 hover:text-foreground"
                }`}
                disabled={isExporting}
                type="button"
                onClick={() => setMinLevel(value)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset data-feature-guide="log-time-range" className="grid gap-2">
          <legend className="text-sm font-semibold text-foreground">{t("时间范围")}</legend>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                ["today", "今天"],
                ["7d", "近 7 天"],
                ["all", "全部"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                className={`rounded-xl border px-3 py-2 text-sm transition ${
                  range === value
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-panel text-muted hover:border-primary/40 hover:text-foreground"
                }`}
                disabled={isExporting}
                type="button"
                onClick={() => setRange(value)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </fieldset>

        <fieldset data-feature-guide="log-export-format" className="grid gap-2">
          <legend className="text-sm font-semibold text-foreground">{t("导出格式")}</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                ["txt", "TXT 文本"],
                ["zip", "ZIP 日志包"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                className={`rounded-xl border px-3 py-2 text-sm transition ${
                  format === value
                    ? "border-primary bg-primary/10 text-foreground"
                    : "border-border bg-panel text-muted hover:border-primary/40 hover:text-foreground"
                }`}
                disabled={isExporting}
                type="button"
                onClick={() => setFormat(value)}
              >
                {t(label)}
              </button>
            ))}
          </div>
        </fieldset>
      </div>

      <footer data-feature-guide="log-export-actions" className="grid shrink-0 grid-cols-[auto_auto_minmax(0,1fr)_minmax(0,1fr)] items-center gap-2 border-t border-border px-3 py-4 min-[520px]:px-5">
        <Button
          className="min-w-0 gap-1.5 px-2 min-[520px]:px-2.5"
          maxWidth={false}
          size="sm"
          disabled={isExporting}
          type="button"
          variant="ghost"
          onClick={() => {
            if (!isExporting) {
              onClose();
            }
          }}
        >
          {t("取消")}
        </Button>
        <Button
          className="min-w-0 gap-1.5 px-2 min-[520px]:px-2.5"
          maxWidth={false}
          size="sm"
          disabled={isExporting}
          icon={<ScrollText size={14} />}
          type="button"
          variant="secondary"
          onClick={() => onExport(selection)}
        >
          {activeAction === "save" ? t("导出中...") : t("导出日志")}
        </Button>
        <Button
          className="min-w-0 gap-1.5 px-2 min-[520px]:px-2.5"
          maxWidth={false}
          size="sm"
          disabled={isExporting}
          icon={<ExternalLink size={14} />}
          type="button"
          variant="secondary"
          onClick={() => onGithubFeedback(selection)}
        >
          {activeAction === "github" ? t("正在准备 GitHub 反馈...") : t("去 GitHub 反馈")}
        </Button>
        <Button
          className="min-w-0 gap-1.5 px-2 min-[520px]:px-2.5"
          maxWidth={false}
          size="sm"
          disabled={isExporting}
          icon={<ExternalLink size={14} />}
          type="button"
          variant="primary"
          onClick={() => isAuthenticated ? onFeedback(selection) : setShowLoginReminder(true)}
        >
          {activeAction === "feedback" ? t("正在准备反馈...") : t("前往网页反馈")}
        </Button>
      </footer>
      </>
      )}
    </AppDialog>
  );
}
