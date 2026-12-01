import { createContext, createElement, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocale } from "@/components/LocaleProvider";
import { useShallow } from "zustand/react/shallow";
import { useLibraryStore } from "@/features/library/store/useLibraryStore";
import type { AsrModelId } from "@/types/suyanApi";
import type { VoiceInputDestination, VoiceInputPhase, VoiceInputStatus } from "@/types/voiceInput";
export type { VoiceInputPhase } from "@/types/voiceInput";
import {
  createTodoSpeechRecognition,
  postProcessTodoVoiceText,
  todoVoiceErrorKey,
  type TodoSpeechRecognition,
} from "../todos/utils/todoVoiceInput";
import { startTodoVoiceCapture, type TodoVoiceCapture } from "../todos/utils/todoVoiceCapture";
import { getVoiceInputShortcut, loadVoiceInputShortcut, subscribeVoiceInputShortcut } from "../utils/voiceInputShortcut";

export type UseVoiceInputOptions = {
  language: string;
  vocabulary?: readonly string[];
  onTranscript: (text: string) => void | Promise<void>;
  onPreview?: (text: string) => void;
  onStart?: () => void;
};

type VoiceInputTarget = {
  id: object;
  currentOptions: { current: UseVoiceInputOptions };
};

type VoiceInputContextValue = {
  registerTarget: (target: VoiceInputTarget) => () => void;
  activateTarget: (target: VoiceInputTarget) => void;
  phase: VoiceInputPhase;
  message: string;
  shortcut: string;
  inputLevel: number;
  preview: string;
  toggleVoice: () => void;
};

const VoiceInputContext = createContext<VoiceInputContextValue | null>(null);
const EMPTY_VOCABULARY: readonly string[] = [];

function isRecognitionInProgress(value: VoiceInputPhase): boolean {
  return value === "recognizing";
}

export function VoiceInputProvider({ children }: { children: ReactNode }) {
  const { isEnglish, t } = useLocale();
  const theme = useLibraryStore(useShallow((state) => ({
    mode: state.themeMode,
    themePreset: state.themePreset,
    themeAccent: state.themeAccent,
    themeCustomAccent: state.themeCustomAccent,
    themeCustomAccents: state.themeCustomAccents,
    themeAccentOpacity: state.themeAccentOpacity,
    customTheme: state.customTheme,
  })));
  const [phase, setPhase] = useState<VoiceInputPhase>("idle");
  const [message, setMessage] = useState("");
  const [inputLevel, setInputLevel] = useState(0);
  const [preview, setPreview] = useState("");
  const [shortcut, setShortcut] = useState(getVoiceInputShortcut);
  const targetsRef = useRef(new Map<object, VoiceInputTarget>());
  const activeTargetRef = useRef<VoiceInputTarget | null>(null);
  const sessionTargetRef = useRef<VoiceInputTarget | null>(null);
  const pendingDestinationRef = useRef<VoiceInputDestination>({ kind: "application", targetWindow: null });
  const sessionDestinationRef = useRef<VoiceInputDestination>({ kind: "application", targetWindow: null });
  const captureRef = useRef<TodoVoiceCapture | null>(null);
  const recognitionRef = useRef<TodoSpeechRecognition | null>(null);
  const modelRef = useRef<AsrModelId | null>(null);
  const mountedRef = useRef(true);
  const transcriptRef = useRef("");
  const finishTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const phaseRef = useRef<VoiceInputPhase>("idle");
  const englishRef = useRef(isEnglish);
  const translateRef = useRef(t);

  englishRef.current = isEnglish;
  translateRef.current = t;

  const changePhase = useCallback((next: VoiceInputPhase) => {
    phaseRef.current = next;
    if (mountedRef.current) setPhase(next);
  }, []);

  const finishPhase = useCallback((next: "complete" | "error") => {
    if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
    changePhase(next);
    finishTimerRef.current = setTimeout(() => {
      finishTimerRef.current = null;
      setMessage("");
      changePhase("idle");
    }, next === "complete" ? 1000 : 2600);
  }, [changePhase]);

  const getCurrentTarget = useCallback(() => {
    const active = activeTargetRef.current;
    if (active && targetsRef.current.has(active.id)) return active;
    return null;
  }, []);

  const processTranscript = useCallback(async (text: string) => {
    const target = sessionTargetRef.current;
    const options = target?.currentOptions.current;
    const result = postProcessTodoVoiceText(text, options?.vocabulary ?? EMPTY_VOCABULARY, englishRef.current);
    if (!result) return "";

    if (sessionDestinationRef.current.kind === "external") {
      const delivery = await window.suyanApi.deliverVoiceInputText(result, sessionDestinationRef.current.targetWindow);
      if (!delivery.ok) throw new Error(translateRef.current("文本没有插入目标窗口，请保持原输入框处于前台后重试。"));
      return result;
    }

    if (options) {
      await options.onTranscript(result);
      return result;
    }

    const delivery = await window.suyanApi.deliverVoiceInputText(result, sessionDestinationRef.current.targetWindow);
    if (!delivery.ok) throw new Error(translateRef.current("请先点击一个文本输入框，再使用语音输入。"));
    return result;
  }, []);

  const toggleVoice = useCallback(async () => {
    if (phaseRef.current === "starting" || phaseRef.current === "recognizing") return;
    if (phaseRef.current === "complete" || phaseRef.current === "error") {
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
      finishTimerRef.current = null;
      setMessage("");
      changePhase("idle");
    }

    const activeCapture = captureRef.current;
    if (activeCapture) {
      captureRef.current = null;
      setInputLevel(0);
      changePhase("recognizing");
      setMessage(translateRef.current("正在转换文本…"));
      try {
        const wav = await activeCapture.stop();
        if (!mountedRef.current) return;
        if (wav.byteLength === 0) {
          setMessage(translateRef.current("没有识别到语音，请再说一次或直接输入。"));
          finishPhase("error");
          return;
        }
        const modelId = modelRef.current;
        if (!modelId) throw new Error("ASR model is unavailable");
        const result = await window.suyanApi.asrTranscribe({ modelId, wav });
        if (!mountedRef.current) return;
        if (!result.ok) throw new Error(result.error.message);
        const recognized = await processTranscript(result.data.text);
        setMessage(recognized ? translateRef.current("已输入识别文本。") : translateRef.current("没有识别到语音，请再说一次或直接输入。"));
        finishPhase(recognized ? "complete" : "error");
      } catch (error) {
        if (mountedRef.current) {
          setMessage(error instanceof Error && error.message ? error.message : translateRef.current("语音识别失败，请重试或直接输入。"));
          finishPhase("error");
        }
      } finally {
        modelRef.current = null;
        if (isRecognitionInProgress(phaseRef.current)) changePhase("idle");
      }
      return;
    }

    const activeRecognition = recognitionRef.current;
    if (activeRecognition) {
      activeRecognition.stop();
      return;
    }

    setMessage("");
    setInputLevel(0);
    setPreview("");
    const destination = pendingDestinationRef.current;
    pendingDestinationRef.current = { kind: "application", targetWindow: null };
    sessionDestinationRef.current = destination;
    const target = destination.kind === "external" ? null : getCurrentTarget();
    sessionTargetRef.current = target;
    target?.currentOptions.current.onStart?.();
    changePhase("starting");

    let selectedModel: AsrModelId | null = null;
    try {
      const result = await window.suyanApi.asrModels();
      if (result.ok) {
        const { models, selected } = result.data;
        selectedModel = models.find((model) => model.id === selected && model.installed)?.id
          ?? models.find((model) => model.installed)?.id
          ?? null;
      }
    } catch {
      selectedModel = null;
    }

    if (!mountedRef.current) return;
    if (selectedModel) {
      try {
        const capture = await startTodoVoiceCapture((level) => {
          if (mountedRef.current) setInputLevel(level);
        });
        if (!mountedRef.current) { capture.cancel(); return; }
        captureRef.current = capture;
        modelRef.current = selectedModel;
        setMessage(translateRef.current("正在录音，再按一次快捷键结束。"));
        changePhase("listening");
      } catch {
        setMessage(translateRef.current("麦克风打开失败，请检查权限。"));
        changePhase("idle");
      }
      return;
    }

    if (navigator.permissions?.query) {
      try {
        const status = await navigator.permissions.query({ name: "microphone" as PermissionName });
        if (status.state === "denied") {
          setMessage(translateRef.current("语音输入被拒绝，请在系统设置中允许使用麦克风。"));
          finishPhase("error");
          return;
        }
      } catch {
        // Browsers without microphone permission queries continue to recognition.
      }
    }

    const recognition = createTodoSpeechRecognition();
    if (!recognition) {
      setMessage(translateRef.current("还没有本地语音模型，请到「模块管理」下载后再用语音输入。"));
      finishPhase("error");
      return;
    }

    transcriptRef.current = "";
    recognition.lang = target?.currentOptions.current.language ?? (isEnglish ? "en-US" : "zh-CN");
    recognition.onresult = (event) => {
      let finalChunk = "";
      let interim = "";
      for (let index = event.resultIndex; index < event.results.length; index += 1) {
        const result = event.results[index];
        const transcript = result?.[0]?.transcript ?? "";
        if (result?.isFinal) finalChunk += transcript;
        else interim += transcript;
      }
      if (finalChunk) transcriptRef.current += finalChunk;
      const options = sessionTargetRef.current?.currentOptions.current;
      const text = postProcessTodoVoiceText(`${transcriptRef.current}${interim}`, options?.vocabulary ?? EMPTY_VOCABULARY, englishRef.current);
      if (text) {
        setPreview(text);
        options?.onPreview?.(text);
      }
    };
    recognition.onerror = (event) => {
      const key = todoVoiceErrorKey(event.error);
      if (key && mountedRef.current) setMessage(translateRef.current(key));
    };
    recognition.onend = () => {
      recognitionRef.current = null;
      if (!mountedRef.current) return;
      const transcript = transcriptRef.current;
      setPreview("");
      sessionTargetRef.current?.currentOptions.current.onPreview?.("");
      if (!transcript) {
        setMessage(translateRef.current("没有识别到语音，请再说一次或直接输入。"));
        finishPhase("error");
        return;
      }
      changePhase("recognizing");
      setMessage(translateRef.current("正在转换文本…"));
      void processTranscript(transcript)
        .then((recognized) => {
          if (!mountedRef.current) return;
          setMessage(recognized ? translateRef.current("已输入识别文本。") : translateRef.current("没有识别到语音，请再说一次或直接输入。"));
          finishPhase(recognized ? "complete" : "error");
        })
        .catch((error) => {
          if (!mountedRef.current) return;
          setMessage(error instanceof Error && error.message ? error.message : translateRef.current("语音识别失败，请重试或直接输入。"));
          finishPhase("error");
        });
    };

    recognitionRef.current = recognition;
    try {
      recognition.start();
      setMessage(translateRef.current("正在录音，再按一次快捷键结束。"));
      changePhase("listening");
    } catch {
      recognitionRef.current = null;
      setMessage(translateRef.current("语音输入暂时不可用，请手动输入。"));
      finishPhase("error");
    }
  }, [changePhase, finishPhase, getCurrentTarget, isEnglish, processTranscript]);

  const setPendingDestination = useCallback((destination: VoiceInputDestination) => {
    pendingDestinationRef.current = destination;
  }, []);

  useEffect(() => {
    let active = true;
    const unsubscribe = subscribeVoiceInputShortcut(() => setShortcut(getVoiceInputShortcut()));
    void loadVoiceInputShortcut().then((value) => { if (active) setShortcut(value); });
    return () => { active = false; unsubscribe(); };
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      if (finishTimerRef.current) clearTimeout(finishTimerRef.current);
      const capture = captureRef.current;
      captureRef.current = null;
      capture?.cancel();
      const recognition = recognitionRef.current;
      recognitionRef.current = null;
      if (recognition) {
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
        recognition.abort();
      }
    };
  }, []);

  const registerTarget = useCallback((target: VoiceInputTarget) => {
    targetsRef.current.set(target.id, target);
    activeTargetRef.current = target;
    return () => {
      targetsRef.current.delete(target.id);
      if (activeTargetRef.current?.id === target.id) activeTargetRef.current = null;
      if (sessionTargetRef.current?.id === target.id && phaseRef.current === "idle") sessionTargetRef.current = null;
    };
  }, []);

  const activateTarget = useCallback((target: VoiceInputTarget) => {
    if (targetsRef.current.has(target.id)) activeTargetRef.current = target;
  }, []);

  const contextValue: VoiceInputContextValue = {
    registerTarget, activateTarget, phase, message, shortcut, inputLevel, preview,
    toggleVoice,
  };

  useEffect(() => {
    const unsubscribe = window.suyanApi.onVoiceInputHotkey((destination) => {
      if (phaseRef.current === "idle" || phaseRef.current === "complete" || phaseRef.current === "error") {
        setPendingDestination(destination);
      }
      void toggleVoice();
    });
    return unsubscribe;
  }, [setPendingDestination, toggleVoice]);

  useEffect(() => {
    const status: VoiceInputStatus = {
      phase: phase === "idle" && message ? "error" : phase,
      shortcut, inputLevel, preview, message,
      language: isEnglish ? "en-US" : "zh-CN",
      theme,
    };
    window.suyanApi.publishVoiceInputStatus(status);
  }, [phase, shortcut, inputLevel, preview, message, isEnglish, theme]);

  return createElement(VoiceInputContext.Provider, { value: contextValue }, children);
}

export function useVoiceInput(options: UseVoiceInputOptions) {
  const context = useContext(VoiceInputContext);
  if (!context) throw new Error("useVoiceInput must be used inside VoiceInputProvider");
  const idRef = useRef<object>({});
  const currentOptions = useRef(options);
  currentOptions.current = options;
  const targetRef = useRef<VoiceInputTarget>({ id: idRef.current, currentOptions });
  const vocabularyKey = options.vocabulary?.join("\u0000") ?? "";

  useEffect(() => context.registerTarget(targetRef.current), [context.registerTarget]);

  return {
    phase: context.phase, message: context.message, shortcut: context.shortcut,
    inputLevel: context.inputLevel, preview: context.preview, toggleVoice: context.toggleVoice,
    onFocusCapture: () => context.activateTarget(targetRef.current),
    onPointerDownCapture: () => context.activateTarget(targetRef.current),
    vocabularyKey,
  };
}
