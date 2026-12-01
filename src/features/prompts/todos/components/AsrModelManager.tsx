import { useCallback, useEffect, useState } from "react";
import { LoaderCircle, Trash2 } from "lucide-react";

import { useLocale } from "@/components/LocaleProvider";
import { Button } from "@/components/ui/Button";
import { Capsule } from "@/components/ui/Capsule";
import { IconTooltipButton } from "@/components/ui/IconTooltipButton";
import type { AsrInstallProgress, AsrModelId, AsrModelPaths } from "@/types/suyanApi";
import { VoiceShortcutSettings } from "@/features/prompts/components/VoiceShortcutSettings";

type AsrModelRow = {
  id: AsrModelId;
  label: string;
  detail: string;
  approxBytes: number;
  installed: boolean;
  installedDir: string | null;
};

type AsrModelManagerProps = {
  disabled?: boolean;
  refreshKey?: number;
  onPathsLoaded?: (paths: AsrModelPaths) => void;
  onInstalledCountChanged?: (count: number) => void;
};

/**
 * 语音模型区。刻意沿用「依赖」分组里 ModuleRow 的卡片语言
 * （标题 + 已安装/可用胶囊 + 说明 + 依赖 + 右侧启用开关 + 删除），
 * 不再单独一套样式，避免看起来像另一个系统的页面。
 */
export function AsrModelManager({ disabled = false, refreshKey = 0, onPathsLoaded, onInstalledCountChanged }: AsrModelManagerProps = {}) {
  const { t } = useLocale();
  const [rows, setRows] = useState<AsrModelRow[]>([]);
  const [selected, setSelected] = useState<AsrModelId>("zipformer-14m-int8");
  const [busyModel, setBusyModel] = useState<AsrModelId | null>(null);
  const [progress, setProgress] = useState(0);
  const [message, setMessage] = useState("");

  const load = useCallback(async () => {
    const result = await window.suyanApi.asrModels();
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    setRows(result.data.models);
    onPathsLoaded?.(result.data.paths);
    onInstalledCountChanged?.(result.data.models.filter((model) => model.installed).length);
    setSelected(result.data.selected);
  }, [onPathsLoaded, onInstalledCountChanged]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => {
    return window.suyanApi.onAsrInstallProgress((event: AsrInstallProgress) => {
      setBusyModel(event.modelId);
      setProgress(event.percent);
    });
  }, []);

  async function selectModel(modelId: AsrModelId) {
    const result = await window.suyanApi.asrSelectModel(modelId);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    setSelected(modelId);
    setMessage(t("已切换本地语音模型。"));
  }

  async function installModel(modelId: AsrModelId) {
    setBusyModel(modelId);
    setProgress(0);
    const result = await window.suyanApi.asrInstallModel(modelId);
    setBusyModel(null);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    setMessage(t("语音模型已安装。"));
    await load();
  }

  async function importModel(modelId: AsrModelId) {
    setBusyModel(modelId);
    const result = await window.suyanApi.asrImportModel(modelId);
    setBusyModel(null);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    if (result.data.canceled) return;
    setMessage(t("已导入语音模型。"));
    await load();
  }

  async function removeModel(modelId: AsrModelId) {
    setBusyModel(modelId);
    const result = await window.suyanApi.asrRemoveModel(modelId);
    setBusyModel(null);
    if (!result.ok) {
      setMessage(result.error.message);
      return;
    }
    if (selected === modelId) await selectModel("zipformer-14m-int8");
    setMessage(t("语音模型已删除。"));
    await load();
  }

  return (
    <section data-feature-guide="asr-model-manager" className="grid gap-3 rounded-md border border-border bg-background p-4">
      <div>
        <p className="text-sm font-semibold text-foreground">{t("语音识别")}</p>
        <p className="mt-1 text-xs leading-5 text-muted">
          {t("本地离线识别；可按需安装或导入语音模型，已安装模型可随时切换，也可以把模型文件夹放入收件目录。")}
        </p>
      </div>

      <div className="grid gap-3">
        {rows.map((row) => {
          const isBusy = busyModel === row.id;
          const isActive = selected === row.id;
          return (
            <div className="grid gap-3 rounded-md border border-border/80 bg-panel/40 px-3 py-3" key={row.id}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="text-sm font-medium text-foreground">{row.label}</p>
                    {row.installed ? (
                      <Capsule size="sm" tone="sage" variant="outline">
                        {t("已安装")}
                      </Capsule>
                    ) : (
                      <Capsule size="sm" tone="sand" variant="outline">
                        {t("未安装")}
                      </Capsule>
                    )}
                    {row.installed ? (
                      <Capsule size="sm" tone="mist" variant="outline">
                        {t("可用")}
                      </Capsule>
                    ) : (
                      <Capsule size="sm" tone="stone" variant="outline">
                        {t("不可用")}
                      </Capsule>
                    )}
                    {isActive && row.installed ? (
                      <Capsule size="sm" tone="stone" variant="outline">
                        {t("当前使用")}
                      </Capsule>
                    ) : null}
                  </div>
                  <p className="mt-1 text-xs leading-5 text-muted">
                    {t(row.detail)} · {Math.round(row.approxBytes / 1024 / 1024)} MB
                    {isBusy ? ` · ${progress}%` : ""}
                  </p>
                  <p className="mt-1 text-[11px] text-muted">{t("依赖：sherpa-onnx（本地运行，无需联网）")}</p>
                  {row.installedDir ? (
                    <p className="mt-1 break-all text-[11px] leading-4 text-muted/80" title={row.installedDir}>
                      {t("模型目录：")}
                      {row.installedDir}
                    </p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-1.5 self-start">
                  <label className="flex items-center gap-2 text-xs text-muted">
                    <span>{isActive ? t("已启用") : t("已停用")}</span>
                    <input
                      aria-label={t("{label}启用开关", { label: row.label })}
                      checked={isActive}
                      className="size-4 accent-[var(--color-primary)]"
                      disabled={!row.installed || busyModel !== null || disabled}
                      type="checkbox"
                      onChange={(event) => {
                        if (event.target.checked) void selectModel(row.id);
                      }}
                    />
                    {isBusy ? <LoaderCircle size={12} className="animate-spin" /> : null}
                  </label>
                  {row.installed ? (
                    <IconTooltipButton
                      ariaLabel={t("删除「{label}」", { label: row.label })}
                      disabled={busyModel !== null || disabled}
                      icon={<Trash2 size={13} />}
                      label={t("删除「{label}」", { label: row.label })}
                      size="sm"
                      tooltipPlacement="left"
                      variant="danger"
                      onClick={() => void removeModel(row.id)}
                    />
                  ) : null}
                </div>
              </div>

              {row.installed ? null : (
                <div className="grid gap-2 rounded-md border border-border/80 bg-background/70 px-3 py-2">
                  <p className="text-[11px] leading-5 text-muted">
                    {t("这个模型还没安装。可以在线下载，或导入已签名的离线三件套。")}
                  </p>
                  {isBusy ? (
                    <div className="grid gap-1.5">
                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/60">
                        <div
                          className="h-full rounded-full bg-primary transition-[width]"
                          style={{ width: `${Math.round(progress)}%` }}
                        />
                      </div>
                      <span className="text-[11px] tabular-nums text-muted">
                        {t("正在下载并校验…")} {Math.round(progress)}%
                      </span>
                    </div>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      <Button size="sm" type="button" variant="secondary" disabled={busyModel !== null || disabled} onClick={() => void installModel(row.id)}>
                        {t("下载安装")}
                      </Button>
                      <Button size="sm" type="button" variant="secondary" disabled={busyModel !== null || disabled} onClick={() => void importModel(row.id)}>
                        {t("离线导入")}
                      </Button>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <VoiceShortcutSettings />

      {message ? <p className="text-xs text-muted">{message}</p> : null}
    </section>
  );
}
