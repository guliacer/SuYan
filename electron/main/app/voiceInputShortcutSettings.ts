import { app, globalShortcut } from "electron";
import path from "node:path";
import { logger } from "../appLogger";
import type { VoiceInputShortcutPreferences } from "../../../src/types/suyanApi";
import { DEFAULT_VOICE_INPUT_SHORTCUT, normalizeVoiceInputShortcut } from "../../shared/voiceInputShortcut";
import { createVoiceInputShortcutRuntime } from "./voiceInputShortcutRuntime";
import { createVoiceInputShortcutStore } from "./voiceInputShortcutStore";

let store: ReturnType<typeof createVoiceInputShortcutStore> | null = null;
let globalShortcutRuntime: ReturnType<typeof createVoiceInputShortcutRuntime> | null = null;
let recordingGlobalShortcut = false;
let onVoiceInputToggle: (() => void) | null = null;

function getStore() {
  if (!store) {
    store = createVoiceInputShortcutStore(
      path.join(app.getPath("userData"), "library", "voice-input-settings.json"),
    );
  }
  return store;
}

export async function readVoiceInputShortcutPreferences() {
  return getStore().read();
}

export async function saveVoiceInputShortcutPreferences(input: unknown) {
  const record = input && typeof input === "object" ? input as Record<string, unknown> : {};
  const shortcut = normalizeVoiceInputShortcut(typeof record.shortcut === "string" ? record.shortcut : "");
  if (!shortcut) throw new Error("语音输入快捷键无效。");
  const previous = await getStore().read();
  const runtimeResult = globalShortcutRuntime?.setShortcut(shortcut);
  if (runtimeResult && !runtimeResult.ok) {
    throw new Error("快捷键已被系统或其他应用占用，请换一个组合键后重试。");
  }
  try {
    return await getStore().save({ shortcut, configured: true });
  } catch (error) {
    if (previous.configured) globalShortcutRuntime?.setShortcut(previous.shortcut);
    else globalShortcutRuntime?.setShortcut(DEFAULT_VOICE_INPUT_SHORTCUT);
    throw error;
  }
}

export async function initializeGlobalVoiceInputShortcut(onToggle: () => void): Promise<void> {
  onVoiceInputToggle = onToggle;
  globalShortcutRuntime = createVoiceInputShortcutRuntime(globalShortcut, () => onVoiceInputToggle?.());
  const preferences = await readVoiceInputShortcutPreferences();
  const result = globalShortcutRuntime.setShortcut(preferences.shortcut || DEFAULT_VOICE_INPUT_SHORTCUT);
  if (!result.ok) {
    logger.warn("voice-input", "global-shortcut-registration-failed", {
      code: "VOICE_SHORTCUT_REGISTRATION_FAILED",
      shortcut: preferences.shortcut,
      message: "快捷键被占用，当前没有启用全局语音快捷键。",
    });
  }
}

export function setVoiceInputShortcutCaptureActive(active: boolean): void {
  if (recordingGlobalShortcut === active) return;
  recordingGlobalShortcut = active;
  globalShortcutRuntime?.setCaptureActive(active);
}

export function shutdownGlobalVoiceInputShortcut(): void {
  globalShortcutRuntime?.shutdown();
  globalShortcutRuntime = null;
  onVoiceInputToggle = null;
  recordingGlobalShortcut = false;
}
