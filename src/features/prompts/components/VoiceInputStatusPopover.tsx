import { createPortal } from "react-dom";
import { LoaderCircle, Mic } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";
import type { VoiceInputPhase } from "@/features/prompts/hooks/useVoiceInput";

type Props = {
  phase: VoiceInputPhase;
  shortcut: string;
  inputLevel: number;
  preview?: string;
};

function VoiceWaveform({ level, mirrored = false }: { level: number; mirrored?: boolean }) {
  const gains = [0.34, 0.55, 0.8, 1, 0.68];
  const normalizedLevel = Math.max(0, Math.min(1, level));

  return (
    <span aria-hidden="true" className={`flex h-8 items-center gap-[3px] ${mirrored ? "flex-row-reverse" : ""}`}>
      {gains.map((gain, index) => (
        <span
          key={index}
          className="w-[3px] rounded-full bg-primary/80 motion-safe:transition-[height] motion-safe:duration-100"
          style={{ height: `${4 + normalizedLevel * gain * 24}px` }}
        />
      ))}
    </span>
  );
}

export function VoiceInputStatusPopover({ phase, shortcut, inputLevel, preview }: Props) {
  const { t } = useLocale();
  if (phase === "idle" || typeof document === "undefined") return null;

  const isListening = phase === "listening";
  const waveformLevel = Math.max(inputLevel, preview ? 0.5 : 0);

  return createPortal(
    <div
      className="pointer-events-none fixed left-1/2 z-[1200] w-[min(380px,calc(100vw-24px))] -translate-x-1/2"
      style={{ bottom: "max(46px, env(safe-area-inset-bottom))" }}
    >
      <div
        role="status"
        aria-live="polite"
        className="voice-input-status-enter rounded-2xl border border-border bg-panel/95 px-5 py-3.5 text-center text-foreground shadow-elevated backdrop-blur-xl"
      >
      {isListening ? (
        <>
          <div className="flex items-center justify-center gap-2.5">
            <VoiceWaveform level={waveformLevel} mirrored />
            <span className="relative flex size-9 shrink-0 items-center justify-center rounded-full bg-danger-soft text-danger motion-safe:animate-pulse">
              <span aria-hidden="true" className="absolute inset-0 rounded-full ring-1 ring-danger/20" />
              <Mic size={17} />
            </span>
            <VoiceWaveform level={waveformLevel} />
          </div>
          <p className="mt-1 text-xs font-semibold">{t("语音正在输入")}</p>
          <p className="mt-0.5 text-[11px] text-muted">
            {t("正在聆听…")} · {shortcut}
          </p>
          {preview ? <p className="mt-1 line-clamp-2 text-[11px] text-muted">{preview}</p> : null}
        </>
      ) : (
        <div className="flex items-center justify-center gap-2.5 py-1">
          <LoaderCircle size={18} className="shrink-0 motion-safe:animate-spin text-primary" />
          <div className="text-left">
            <p className="text-xs font-semibold">{t(phase === "recognizing" ? "正在转换文本…" : "正在准备语音输入…")}</p>
            <p className="mt-0.5 text-[11px] text-muted">
              {t(phase === "recognizing" ? "识别完成后将自动填入正文。" : "正在聆听…")}
            </p>
          </div>
          {phase === "recognizing" ? (
            <span aria-hidden="true" className="ml-0.5 flex items-center gap-1">
              {[0, 1, 2].map((dot) => (
                <span key={dot} className="size-1 rounded-full bg-primary motion-safe:animate-pulse" style={{ animationDelay: `${dot * 160}ms` }} />
              ))}
            </span>
          ) : null}
        </div>
      )}
      </div>
    </div>,
    document.body,
  );
}