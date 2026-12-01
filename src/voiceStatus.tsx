import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { AlertCircle, Check, LoaderCircle, Mic } from "lucide-react";
import type { VoiceInputPhase, VoiceInputStatus } from "./types/voiceInput";
import { applyThemeModeToRoot } from "./features/library/utils/themeMode";
import "./styles/tokens.css";

const initialStatus: VoiceInputStatus = {
  phase: "idle", shortcut: "Alt+M", inputLevel: 0, preview: "", message: "", language: "zh-CN",
};

const labels: Record<VoiceInputPhase, { title: string; detail: string }> = {
  idle: { title: "", detail: "" },
  starting: { title: "正在准备语音输入", detail: "正在连接麦克风" },
  listening: { title: "语音正在输入", detail: "再按一次快捷键结束" },
  recognizing: { title: "正在转换文本", detail: "识别完成后会自动输入" },
  complete: { title: "语音已输入", detail: "" },
  error: { title: "语音输入未完成", detail: "请查看素言中的提示" },
};

function Waveform({ level }: { level: number }) {
  const normalized = Math.max(0, Math.min(1, level));
  const gains = [0.42, 0.72, 1, 0.72, 0.42];
  return (
    <span aria-hidden="true" className="flex h-7 shrink-0 items-center gap-[2px] text-secondary">
      {gains.map((gain, index) => (
        <span
          key={index}
          className="voice-status-wave-bar w-[2px] rounded-full bg-current opacity-85"
          style={{ height: `${3 + normalized * gain * 17}px`, animationDelay: `${index * 65}ms` }}
        />
      ))}
    </span>
  );
}

function VoiceStatus() {
  const [status, setStatus] = useState(initialStatus);
  const appliedThemeRef = useRef("");
  useEffect(() => window.voiceStatusApi.onStatus(setStatus), []);
  useLayoutEffect(() => {
    if (!status.theme) return;
    const key = JSON.stringify(status.theme);
    if (appliedThemeRef.current === key) return;
    applyThemeModeToRoot(status.theme.mode, document.documentElement, status.theme);
    appliedThemeRef.current = key;
  }, [status.theme]);
  if (status.phase === "idle") return null;

  const isEnglish = status.language === "en-US";
  const copy = labels[status.phase];
  const title = isEnglish ? ({
    starting: "Preparing voice input", listening: "Recording speech", recognizing: "Converting speech",
    complete: "Text inserted", error: "Voice input did not finish", idle: "",
  } as const)[status.phase] : copy.title;
  const detail = isEnglish ? ({
    starting: "Connecting to microphone", listening: "Press the shortcut again to stop",
    recognizing: "Text will be inserted when ready", complete: "", error: "Check the message in SuYan", idle: "",
  } as const)[status.phase] : copy.detail;

  const isListening = status.phase === "listening";
  const isRecognizing = status.phase === "recognizing" || status.phase === "starting";
  const isComplete = status.phase === "complete";
  const isError = status.phase === "error";
  const secondary = isListening
    ? `${detail} · ${status.shortcut}`
    : status.message || detail;

  return (
    <main className="flex h-full w-full items-end justify-center px-3 pb-1">
      <section
        role="status"
        aria-live="polite"
        className={`voice-status-enter flex min-h-[64px] w-full items-center justify-center gap-2.5 rounded-full border px-3.5 py-2 text-foreground shadow-elevated backdrop-blur-xl transition-colors duration-150 ${isListening ? "border-primary/35 bg-primary text-primary-foreground" : "border-border/80 bg-panel/95"}`}
      >
        {isListening ? (
          <>
            <Waveform level={status.inputLevel} />
            <span className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary-foreground/15 text-primary-foreground">
              <Mic size={16} />
            </span>
            <Waveform level={status.inputLevel} />
          </>
        ) : isRecognizing ? (
          <LoaderCircle size={19} className="shrink-0 motion-safe:animate-spin text-primary" />
        ) : isComplete ? (
          <Check size={19} className="shrink-0 text-primary" />
        ) : isError ? (
          <AlertCircle size={19} className="shrink-0 text-danger" />
        ) : null}
        <div className="min-w-0 flex-1 text-left">
          <p className="truncate text-xs font-semibold">{title}</p>
          <p className={`mt-0.5 truncate text-[10px] ${isListening ? "text-primary-foreground/75" : "text-muted"}`}>
            {secondary}
          </p>
          {isListening && status.preview ? (
            <p className="mt-0.5 line-clamp-1 text-[10px] text-primary-foreground/75">{status.preview}</p>
          ) : null}
        </div>
      </section>
    </main>
  );
}

const root = document.getElementById("root");
if (root) createRoot(root).render(<VoiceStatus />);