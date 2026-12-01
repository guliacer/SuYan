export const DEFAULT_VOICE_INPUT_SHORTCUT = "Alt+M";

const MODIFIER_ORDER = ["Ctrl", "Alt", "Shift", "Win"] as const;
type VoiceModifier = (typeof MODIFIER_ORDER)[number];
export type ShortcutKeyboardEvent = {
  key: string;
  ctrlKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
  metaKey: boolean;
};

const RESERVED_SHORTCUTS = new Set([
  "Alt+F4", "Ctrl+Q", "Ctrl+W", "Ctrl+Shift+W", "Ctrl+R", "Ctrl+Shift+R",
  "Ctrl+L", "Ctrl+N", "Ctrl+T", "Ctrl+Tab", "Ctrl+Shift+Tab", "Ctrl+F", "Ctrl+H",
  "Alt+Tab", "Alt+Escape", "Ctrl+Escape", "Ctrl+Alt+Delete", "Ctrl+Shift+Escape",
  "Win+A", "Win+C", "Win+E", "Win+G", "Win+H", "Win+I", "Win+K", "Win+L",
  "Win+M", "Win+N", "Win+P", "Win+R", "Win+S", "Win+Space", "Win+U", "Win+V",
  "Win+W", "Win+X", "Win+Z", "Win+D", "Win+Tab", "Win+Shift+S", "Win+Ctrl+Space",
]);

function normalizeKey(key: string): string | null {
  const value = key.trim();
  if (value.length === 1 && /[\p{L}\p{N}]/u.test(value)) return value.toLocaleUpperCase();
  if (/^F(?:[1-9]|1[0-2])$/iu.test(value)) return value.toLocaleUpperCase();
  const aliases: Record<string, string> = {
    " ": "Space",
    Spacebar: "Space",
    Esc: "Escape",
    Del: "Delete",
    ArrowUp: "Up",
    ArrowDown: "Down",
    ArrowLeft: "Left",
    ArrowRight: "Right",
  };
  const candidate = aliases[value] ?? value;
  return ["Space", "Escape", "Enter", "Tab", "Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "Up", "Down", "Left", "Right"].includes(candidate)
    ? candidate
    : null;
}

function normalizeModifier(value: string): VoiceModifier | null {
  const token = value.trim().toLocaleLowerCase();
  if (token === "ctrl" || token === "control") return "Ctrl";
  if (token === "alt" || token === "option") return "Alt";
  if (token === "shift") return "Shift";
  if (token === "win" || token === "meta" || token === "cmd" || token === "command") return "Win";
  return null;
}

function buildShortcut(modifiers: readonly VoiceModifier[], key: string): string | null {
  if (!modifiers.length) return null;
  const shortcut = [...MODIFIER_ORDER.filter((modifier) => modifiers.includes(modifier)), key].join("+");
  return RESERVED_SHORTCUTS.has(shortcut) ? null : shortcut;
}

export function normalizeVoiceInputShortcut(value: string): string | null {
  const parts = value.split("+").map((part) => part.trim()).filter(Boolean);
  if (parts.length < 2) return null;
  const key = normalizeKey(parts[parts.length - 1]);
  if (!key) return null;
  const modifiers: VoiceModifier[] = [];
  for (const part of parts.slice(0, -1)) {
    const modifier = normalizeModifier(part);
    if (!modifier || modifiers.includes(modifier)) return null;
    modifiers.push(modifier);
  }
  return buildShortcut(modifiers, key);
}

export function voiceInputShortcutFromEvent(event: ShortcutKeyboardEvent): string | null {
  const modifiers = [
    event.ctrlKey ? "Ctrl" : null,
    event.altKey ? "Alt" : null,
    event.shiftKey ? "Shift" : null,
    event.metaKey ? "Win" : null,
  ].filter((modifier): modifier is VoiceModifier => modifier !== null);
  const key = normalizeKey(event.key);
  if (!key || !modifiers.length) return null;
  return [...MODIFIER_ORDER.filter((modifier) => modifiers.includes(modifier)), key].join("+");
}

export function matchesVoiceInputShortcut(event: ShortcutKeyboardEvent, shortcut: string): boolean {
  const normalized = normalizeVoiceInputShortcut(shortcut);
  return normalized !== null && voiceInputShortcutFromEvent(event) === normalized;
}

/** Convert the user-facing Win modifier to Electron's cross-platform Super accelerator. */
export function voiceInputShortcutToAccelerator(value: string): string | null {
  const normalized = normalizeVoiceInputShortcut(value);
  return normalized?.split("+").map((part) => part === "Win" ? "Super" : part).join("+") ?? null;
}
