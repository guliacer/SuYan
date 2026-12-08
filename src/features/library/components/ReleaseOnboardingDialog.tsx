import { ArrowRight, AudioLines, ExternalLink, Images, Mic, SlidersHorizontal, Sparkles, type LucideIcon } from "lucide-react";
import { getReleaseHighlights } from "../utils/releaseExperience";
import { useState } from "react";
import { useLocale } from "@/components/LocaleProvider";
import { AppDialog, DialogCloseButton } from "@/components/ui/AppDialog";
import { Button } from "@/components/ui/Button";
import { suyanProjectWebsiteUrl } from "../appVersion";

type ReleaseOnboardingDialogProps = {
  isUpgrade: boolean;
  version: string;
  onComplete: () => Promise<boolean>;
};

const highlightIcons: Record<"microphone" | "sliders" | "waveform" | "image", LucideIcon> = { microphone: Mic, sliders: SlidersHorizontal, waveform: AudioLines, image: Images };

export function ReleaseOnboardingDialog({ isUpgrade, version, onComplete }: ReleaseOnboardingDialogProps) {
  const { t } = useLocale();
  const [isSaving, setIsSaving] = useState(false);
  const [projectIntroductionError, setProjectIntroductionError] = useState<string | null>(null);
  const highlights = getReleaseHighlights(version);

  async function openProjectIntroduction() {
    setProjectIntroductionError(null);
    try {
      const result = await window.suyanApi.openExternalUrl(suyanProjectWebsiteUrl);
      if (!result.ok) setProjectIntroductionError(result.error.message);
    } catch {
      setProjectIntroductionError(t("无法打开项目介绍网站，请稍后重试。"));
    }
  }

  async function finish() {
    if (isSaving) {
      return;
    }

    setIsSaving(true);
    try {
      await onComplete();
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <AppDialog
      overlayClassName="z-[10020] px-4 py-6"
      panelClassName="flex max-h-full w-full max-w-3xl flex-col"
      titleId="release-onboarding-title"
      onClose={() => void finish()}
    >
      <header className="flex items-start justify-between gap-4 border-b border-border px-5 py-4">
        <div className="flex min-w-0 items-start gap-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary">
            <Sparkles size={19} />
          </span>
          <div className="min-w-0">
            <p className="text-xs font-medium text-primary">{t(isUpgrade ? "本次更新引导" : "欢迎使用素言")}</p>
            <h2 className="mt-0.5 text-lg font-semibold" id="release-onboarding-title">
              {t(isUpgrade ? "先了解这次新增与优化" : "先了解素言可以做什么")}
            </h2>
            <p className="mt-1 text-sm leading-6 text-muted">
              {t(isUpgrade ? "当前版本 v{version} 已准备好，下面用几步带你了解主要变化。" : "当前版本 v{version}，用几步了解从灵感到作品的主要工作流。", { version })}
            </p>
          </div>
        </div>
        <DialogCloseButton ariaLabel={t("跳过本次引导")} onClick={() => void finish()} />
      </header>

      <div className="min-h-0 overflow-y-auto px-5 py-5">
        {!isUpgrade ? (
          <section className="mb-4 grid justify-items-center gap-3 rounded-xl border border-primary/25 bg-primary-soft/35 p-4 text-center">
            <div className="grid min-w-0 max-w-full gap-1">
              <h3 className="text-sm font-semibold">{t("软件介绍网址")}</h3>
              <p className="text-sm leading-6 text-muted">{t("访问项目介绍网站，了解素言的功能与主要用法。")}</p>
              <p className="break-all text-xs text-muted">{suyanProjectWebsiteUrl}</p>
            </div>
            <Button
              className="min-h-9 w-full px-3 py-1.5 text-xs"
              icon={<ExternalLink size={14} />}
              multiline
              onClick={() => void openProjectIntroduction()}
              variant="secondary"
            >
              {t("打开项目介绍网站")}
            </Button>
            {projectIntroductionError ? <p className="text-sm text-danger" role="alert">{projectIntroductionError}</p> : null}
          </section>
        ) : null}

        <div className="grid gap-3 min-[640px]:grid-cols-2">
          {highlights.map(({ id, icon, title, description }) => {
            const Icon = highlightIcons[icon];
            return (
            <section className="grid gap-2 rounded-xl border border-border bg-background/70 p-4" key={id}>
              <div className="flex items-center gap-2 text-sm font-semibold text-foreground">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                  <Icon size={16} />
                </span>
                {t(title)}
              </div>
              <p className="text-sm leading-6 text-muted">{t(description)}</p>
            </section>
            );
          })}
        </div>

        {isUpgrade ? (
          <div className="mt-4 rounded-xl border border-primary/25 bg-primary-soft/45 px-4 py-3 text-sm leading-6 text-foreground">
            <strong className="font-semibold">{t("升级前提醒")}</strong>
            <span className="ml-1">{t("安装版升级可能替换软件目录；如需保留本地素材和设置，请先复制整个 data 文件夹到软件目录之外。")}</span>
          </div>
        ) : null}
      </div>

      <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-border px-5 py-4">
        <Button className="min-h-9 px-3 py-1.5 text-xs" disabled={isSaving} variant="ghost" onClick={() => void finish()}>
          {t("跳过本次引导")}
        </Button>
        <Button className="min-h-9 px-3 py-1.5 text-xs" disabled={isSaving} icon={<ArrowRight size={14} />} variant="primary" onClick={() => void finish()}>
          {t("进入素言")}
        </Button>
      </footer>
    </AppDialog>
  );
}
