import type { ThemeAccent, ThemeCustomTheme, ThemeMode, ThemePreset } from "../features/library/types/library";

export type VoiceInputTheme = {
  mode: ThemeMode;
  themePreset: ThemePreset;
  themeAccent: ThemeAccent;
  themeCustomAccent: string;
  themeCustomAccents: [string, string, string];
  themeAccentOpacity: number;
  customTheme: ThemeCustomTheme;
};

export type VoiceInputPhase = "idle" | "starting" | "listening" | "recognizing" | "complete" | "error";

export type VoiceInputDestination = {
  kind: "application" | "external";
  targetWindow: string | null;
};

export type VoiceInputStatus = {
  phase: VoiceInputPhase;
  shortcut: string;
  inputLevel: number;
  preview: string;
  message: string;
  language: "zh-CN" | "en-US";
  theme?: VoiceInputTheme;
};
