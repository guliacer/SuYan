import { LoaderCircle, Mic, MicOff } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";

type Props = {
  phase: "idle" | "starting" | "listening" | "recognizing" | "complete" | "error";
  message: string;
  shortcut: string;
  inputLevel: number;
  preview: string;
  toggleVoice: () => void;
};

export function PromptVoiceInputControl({ phase, message, shortcut, inputLevel, preview, toggleVoice }: Props) {
  const { t } = useLocale();
  const isListening = phase === "listening";
  const isActive = phase !== "idle";

  return (
    <div data-feature-guide="prompt-voice-input" className="flex min-w-0 flex-wrap items-center justify-end gap-2">
      <button
        type="button"
        aria-label={isListening ? t("停止语音输入") : t("语音输入")}
        aria-pressed={isActive}
        title={t("语音输入快捷键 {shortcut}", { shortcut })}
        disabled={phase === "starting" || phase === "recognizing"}
        className={`flex size-8 shrink-0 items-center justify-center rounded-lg transition-colors disabled:cursor-wait disabled:opacity-60 ${isListening ? "bg-danger-soft text-danger" : "text-muted hover:bg-primary-soft hover:text-primary"}`}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => void toggleVoice()}
      >
        {phase === "starting" || phase === "recognizing"
          ? <LoaderCircle size={15} className="motion-safe:animate-spin" />
          : isListening
            ? <MicOff size={15} className="motion-safe:animate-pulse" />
            : <Mic size={15} />}
      </button>
      {!isActive && (message || preview) ? (
        <span role="status" aria-live="polite" className="max-w-full truncate text-[11px] text-muted">
          {preview || message}
        </span>
      ) : null}
    </div>
  );
}