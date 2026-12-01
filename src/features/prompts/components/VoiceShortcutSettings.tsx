import { useEffect, useState } from "react";
import { Keyboard, RotateCcw } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";
import { Button } from "@/components/ui/Button";
import {
  DEFAULT_VOICE_INPUT_SHORTCUT,
  getVoiceInputShortcut,
  loadVoiceInputShortcut,
  normalizeVoiceInputShortcut,
  resetVoiceInputShortcut,
  saveVoiceInputShortcut,
  subscribeVoiceInputShortcut,
  voiceInputShortcutFromEvent,
} from "../utils/voiceInputShortcut";

export function VoiceShortcutSettings() {
  const { t } = useLocale();
  const [shortcut, setShortcut] = useState(DEFAULT_VOICE_INPUT_SHORTCUT);
  const [capturing, setCapturing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeVoiceInputShortcut(() => setShortcut(getVoiceInputShortcut()));
    void loadVoiceInputShortcut().then((value) => {
      if (active) setShortcut(value);
    });
    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    if (!capturing) return;
    window.suyanApi.setVoiceInputShortcutCaptureActive(true);
    const handleKeyDown = (event: KeyboardEvent) => {
      event.preventDefault();
      event.stopPropagation();
      if (event.key === "Escape") {
        setCapturing(false);
        setMessage(t("快捷键录制已取消。"));
        return;
      }
      const nextShortcut = voiceInputShortcutFromEvent(event);
      if (!nextShortcut) {
        setMessage(t("请按下至少包含一个修饰键的快捷键组合。"));
        return;
      }
      if (!normalizeVoiceInputShortcut(nextShortcut)) {
        setMessage(t("快捷键无效或与系统操作冲突，请换一个组合。"));
        return;
      }
      setCapturing(false);
      setSaving(true);
      setMessage(t("正在保存…"));
      window.suyanApi.setVoiceInputShortcutCaptureActive(false);
      void saveVoiceInputShortcut(nextShortcut).then((result) => {
        setSaving(false);
        if (!result.shortcut) {
          setMessage(t(result.error ?? "快捷键保存失败，请重试。"));
          return;
        }
        setShortcut(result.shortcut);
        setMessage(t("语音输入快捷键已更新。"));
      });
    };
    window.addEventListener("keydown", handleKeyDown, true);
    return () => {
      window.removeEventListener("keydown", handleKeyDown, true);
      window.suyanApi.setVoiceInputShortcutCaptureActive(false);
    };
  }, [capturing, t]);

  function reset() {
    setCapturing(false);
    setSaving(true);
    setMessage(t("正在保存…"));
    window.suyanApi.setVoiceInputShortcutCaptureActive(false);
    void resetVoiceInputShortcut().then((saved) => {
      setSaving(false);
      if (!saved.shortcut) {
        setMessage(t(saved.error ?? "快捷键保存失败，请重试。"));
        return;
      }
      setShortcut(saved.shortcut);
      setMessage(t("已恢复默认快捷键。"));
    });
  }

  return (
    <div data-feature-guide="asr-shortcut-settings" className="grid gap-2 rounded-md border border-border/80 bg-background/70 px-3 py-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-medium text-foreground">{t("语音输入快捷键")}</p>
          <p className="mt-1 text-[11px] leading-5 text-muted">
            {capturing ? t("按下新的组合键，按 Esc 取消。") : t("全局语音快捷键 {shortcut}，可在灵感、待办和其他软件的输入框中使用。", { shortcut })}
          </p>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            size="sm"
            type="button"
            variant={capturing ? "primary" : "secondary"}
            disabled={saving}
            icon={<Keyboard size={14} />}
            onClick={() => {
              setMessage("");
              setCapturing(true);
            }}
          >
            {capturing ? t("正在录制…") : shortcut}
          </Button>
          <Button
            aria-label={t("恢复默认快捷键")}
            size="sm"
            type="button"
            variant="secondary"
            disabled={saving}
            icon={<RotateCcw size={13} />}
            onClick={reset}
          >
            {t("恢复默认")}
          </Button>
        </div>
      </div>
      {message ? <p role="status" className="text-[11px] text-muted">{message}</p> : null}
    </div>
  );
}