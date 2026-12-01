import type { VoiceInputTheme } from "../../src/types/voiceInput";
import {
  normalizeThemeAccentOpacity, normalizeThemeCustomAccent, normalizeThemeCustomAccents,
  normalizeThemeCustomTheme, resolveThemeAccent, resolveThemePreset,
} from "../../src/features/library/utils/themeMode";

/** Small, structured palette snapshot shared by the main window and voice overlay. */
export function normalizeVoiceInputTheme(value: unknown): VoiceInputTheme | undefined {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const input = value as Record<string, unknown>;
  const customAccent = normalizeThemeCustomAccent(input.themeCustomAccent);
  return {
    mode: input.mode === "dark" ? "dark" : "light",
    themePreset: resolveThemePreset(input.themePreset),
    themeAccent: resolveThemeAccent(input.themeAccent),
    themeCustomAccent: customAccent,
    themeCustomAccents: normalizeThemeCustomAccents(input.themeCustomAccents, customAccent),
    themeAccentOpacity: normalizeThemeAccentOpacity(input.themeAccentOpacity),
    customTheme: { ...normalizeThemeCustomTheme(input.customTheme), backgroundImageFileName: null },
  };
}
