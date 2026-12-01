import {
  DEFAULT_VOICE_INPUT_SHORTCUT,
  matchesVoiceInputShortcut,
  normalizeVoiceInputShortcut,
  voiceInputShortcutFromEvent,
} from "@/../electron/shared/voiceInputShortcut";
import type { ShortcutKeyboardEvent } from "@/../electron/shared/voiceInputShortcut";

export {
  DEFAULT_VOICE_INPUT_SHORTCUT,
  matchesVoiceInputShortcut,
  normalizeVoiceInputShortcut,
  voiceInputShortcutFromEvent,
};
export type { ShortcutKeyboardEvent };

const STORAGE_KEY = "suyan.voiceInput.shortcut.v1";
const CHANGE_EVENT = "suyan:voice-input-shortcut-change";
let cachedShortcut = DEFAULT_VOICE_INPUT_SHORTCUT;

function publishShortcut(shortcut: string): string {
  const normalized = normalizeVoiceInputShortcut(shortcut) ?? DEFAULT_VOICE_INPUT_SHORTCUT;
  if (cachedShortcut !== normalized) {
    cachedShortcut = normalized;
    if (typeof window !== "undefined") window.dispatchEvent(new Event(CHANGE_EVENT));
  }
  return normalized;
}

function readLegacyShortcut(): string | null {
  if (typeof window === "undefined") return null;
  try {
    const value = window.localStorage.getItem(STORAGE_KEY);
    return value ? normalizeVoiceInputShortcut(value) : null;
  } catch {
    return null;
  }
}

function clearLegacyShortcut(): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.removeItem(STORAGE_KEY);
  } catch {
    // The JSON settings file remains the source of truth.
  }
}

export function getVoiceInputShortcut(): string {
  return cachedShortcut;
}

export async function loadVoiceInputShortcut(): Promise<string> {
  if (typeof window === "undefined" || !window.suyanApi) return cachedShortcut;
  try {
    const result = await window.suyanApi.readVoiceInputShortcutPreferences();
    if (!result.ok) return cachedShortcut;

    const stored = normalizeVoiceInputShortcut(result.data.shortcut) ?? DEFAULT_VOICE_INPUT_SHORTCUT;
    if (!result.data.configured) {
      const legacy = readLegacyShortcut();
      if (legacy) {
        const migrated = await window.suyanApi.saveVoiceInputShortcutPreferences({ shortcut: legacy, configured: true });
        if (migrated.ok) {
          clearLegacyShortcut();
          return publishShortcut(normalizeVoiceInputShortcut(migrated.data.shortcut) ?? legacy);
        }
      }
    } else {
      clearLegacyShortcut();
    }
    return publishShortcut(stored);
  } catch {
    return cachedShortcut;
  }
}

export type VoiceInputShortcutSaveResult = { shortcut: string | null; error: string | null };

export async function saveVoiceInputShortcut(value: string): Promise<VoiceInputShortcutSaveResult> {
  const normalized = normalizeVoiceInputShortcut(value);
  if (!normalized) return { shortcut: null, error: "快捷键无效或与系统操作冲突，请换一个组合。" };
  if (typeof window === "undefined" || !window.suyanApi) return { shortcut: null, error: "快捷键保存失败，请重试。" };
  try {
    const result = await window.suyanApi.saveVoiceInputShortcutPreferences({ shortcut: normalized, configured: true });
    if (!result.ok) return { shortcut: null, error: result.error.message };
    clearLegacyShortcut();
    return { shortcut: publishShortcut(normalizeVoiceInputShortcut(result.data.shortcut) ?? normalized), error: null };
  } catch {
    return { shortcut: null, error: "快捷键保存失败，请重试。" };
  }
}

export async function resetVoiceInputShortcut(): Promise<VoiceInputShortcutSaveResult> {
  return saveVoiceInputShortcut(DEFAULT_VOICE_INPUT_SHORTCUT);
}

export function subscribeVoiceInputShortcut(listener: () => void): () => void {
  if (typeof window === "undefined") return () => undefined;
  window.addEventListener(CHANGE_EVENT, listener);
  return () => window.removeEventListener(CHANGE_EVENT, listener);
}
