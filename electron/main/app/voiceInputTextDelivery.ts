import { execFile } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import { app, clipboard, nativeImage } from "electron";

export type VoiceInputTextDelivery = {
  getForegroundWindow: () => Promise<string | null>;
  readClipboard: () => unknown;
  writeText: (text: string) => void;
  readText: () => string;
  sendPaste: () => void;
  wait: (durationMs: number) => Promise<void>;
  restoreClipboard: (snapshot: unknown) => void;
};

export type VoiceInputTextDeliveryResult =
  | { ok: true }
  | { ok: false; reason: "empty-text" | "target-changed" | "clipboard-unavailable" | "delivery-failed" };

let deliveryInProgress = false;

/** Paste only into the application that was focused when dictation started. */
export async function deliverVoiceInputText(
  text: string,
  targetWindow: string | null,
  adapter: VoiceInputTextDelivery,
): Promise<VoiceInputTextDeliveryResult> {
  const content = text.trim();
  if (!content) return { ok: false, reason: "empty-text" };
  if (deliveryInProgress) return { ok: false, reason: "delivery-failed" };

  deliveryInProgress = true;
  let snapshot: unknown;
  let clipboardChanged = false;
  try {
    if (!targetWindow || await adapter.getForegroundWindow() !== targetWindow) {
      return { ok: false, reason: "target-changed" };
    }

    try {
      snapshot = adapter.readClipboard();
    } catch {
      return { ok: false, reason: "clipboard-unavailable" };
    }

    adapter.writeText(content);
    clipboardChanged = true;
    await adapter.wait(80);

    if (await adapter.getForegroundWindow() !== targetWindow) {
      return { ok: false, reason: "target-changed" };
    }

    adapter.sendPaste();
    await adapter.wait(180);
    return { ok: true };
  } catch {
    return { ok: false, reason: "delivery-failed" };
  } finally {
    if (clipboardChanged) {
      try {
        if (adapter.readText() === content) adapter.restoreClipboard(snapshot);
      } catch {
        // Text insertion succeeded; leave the new clipboard contents if recovery fails.
      }
    }
    deliveryInProgress = false;
  }
}

type KeyboardHookRuntime = {
  uIOhook: { start: () => void; stop: () => void; keyTap: (key: number, modifiers?: number[]) => void };
  UiohookKey: { V: number; Ctrl: number };
};

type ClipboardSnapshot = {
  data: Electron.Data;
  customFormats: Array<{ format: string; buffer: Buffer }>;
};

const standardClipboardFormats = new Set([
  "text/plain", "text/html", "text/rtf", "text/uri-list",
  "image/png", "image/jpeg", "image/bmp", "image/tiff", "image/gif",
  "public.utf8-plain-text", "public.html", "public.rtf", "public.png", "public.tiff",
]);
let keyboardHook: KeyboardHookRuntime | null = null;
let keyboardHookStarted = false;

function getKeyboardHook(): KeyboardHookRuntime {
  if (keyboardHook) return keyboardHook;
  const localRequire = createRequire(__filename);
  try {
    keyboardHook = localRequire("uiohook-napi") as KeyboardHookRuntime;
  } catch {
    if (!app.isPackaged) throw new Error("语音输入键盘组件尚未安装，请重新安装项目依赖。");
    const vendorRequire = createRequire(path.join(process.resourcesPath, "vendor", "package.cjs"));
    keyboardHook = vendorRequire("uiohook-napi") as KeyboardHookRuntime;
  }
  return keyboardHook;
}

function readClipboardSnapshot(): ClipboardSnapshot {
  const data: Electron.Data = {};
  const formats = clipboard.availableFormats();
  if (formats.includes("text/plain") || formats.includes("public.utf8-plain-text")) {
    data.text = clipboard.readText();
  }
  if (formats.includes("text/html") || formats.includes("public.html")) {
    data.html = clipboard.readHTML();
  }
  if (formats.includes("text/rtf") || formats.includes("public.rtf")) {
    data.rtf = clipboard.readRTF();
  }
  const image = clipboard.readImage();
  if (!image.isEmpty()) data.image = nativeImage.createFromBuffer(image.toPNG());

  const customFormats: ClipboardSnapshot["customFormats"] = [];
  for (const format of formats) {
    if (standardClipboardFormats.has(format)) continue;
    try {
      const buffer = clipboard.readBuffer(format);
      if (buffer.length > 0) customFormats.push({ format, buffer: Buffer.from(buffer) });
    } catch {
      // Unsupported clipboard formats are handled by Electron's standard data API.
    }
  }
  return { data, customFormats };
}

function restoreClipboardSnapshot(value: unknown): void {
  const snapshot = value as ClipboardSnapshot;
  clipboard.clear();
  clipboard.write(snapshot.data);
  for (const { format, buffer } of snapshot.customFormats) {
    clipboard.writeBuffer(format, buffer);
  }
}

function getForegroundWindow(): Promise<string | null> {
  if (process.platform !== "win32") return Promise.resolve(null);
  const script = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public static class SuyanVoiceWindow { [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow(); }'; [SuyanVoiceWindow]::GetForegroundWindow().ToInt64().ToString('X')`;
  return new Promise((resolve) => {
    execFile("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", script], {
      windowsHide: true,
      timeout: 3500,
      encoding: "utf8",
    }, (error, stdout) => {
      const handle = stdout.trim();
      resolve(error || !/^[0-9A-F]+$/iu.test(handle) ? null : handle.toUpperCase());
    });
  });
}

export async function captureVoiceInputTargetWindow(): Promise<string | null> {
  return getForegroundWindow();
}

export async function pasteVoiceInputText(
  text: string,
  targetWindow: string | null,
): Promise<VoiceInputTextDeliveryResult> {
  if (process.platform !== "win32") return { ok: false, reason: "delivery-failed" };
  const hook = getKeyboardHook();
  if (!keyboardHookStarted) {
    hook.uIOhook.start();
    keyboardHookStarted = true;
  }
  return deliverVoiceInputText(text, targetWindow, {
    getForegroundWindow,
    readClipboard: readClipboardSnapshot,
    writeText: (value) => clipboard.writeText(value),
    readText: () => clipboard.readText(),
    sendPaste: () => hook.uIOhook.keyTap(hook.UiohookKey.V, [hook.UiohookKey.Ctrl]),
    wait: (durationMs) => new Promise((resolve) => setTimeout(resolve, durationMs)),
    restoreClipboard: restoreClipboardSnapshot,
  });
}

export function shutdownVoiceInputKeyboardHook(): void {
  if (!keyboardHookStarted || !keyboardHook) return;
  keyboardHook.uIOhook.stop();
  keyboardHookStarted = false;
}
