import fs from "node:fs/promises";
import path from "node:path";
import { writeTextFileAtomically } from "../library/libraryJsonPersistence";
import type { VoiceInputShortcutPreferences } from "../../../src/types/suyanApi";

import { DEFAULT_VOICE_INPUT_SHORTCUT, normalizeVoiceInputShortcut } from "../../shared/voiceInputShortcut";
export { DEFAULT_VOICE_INPUT_SHORTCUT } from "../../shared/voiceInputShortcut";

export function createVoiceInputShortcutStore(settingsPath: string) {
  let writeQueue: Promise<void> = Promise.resolve();

  async function read(): Promise<VoiceInputShortcutPreferences> {
    try {
      const raw = await fs.readFile(settingsPath, "utf8");
      const parsed = JSON.parse(raw) as { shortcut?: unknown };
      const shortcut = normalizeVoiceInputShortcut(typeof parsed.shortcut === "string" ? parsed.shortcut : "");
      return shortcut
        ? { shortcut, configured: true }
        : { shortcut: DEFAULT_VOICE_INPUT_SHORTCUT, configured: false };
    } catch {
      return { shortcut: DEFAULT_VOICE_INPUT_SHORTCUT, configured: false };
    }
  }

  function save(input: unknown): Promise<VoiceInputShortcutPreferences> {
    const record = input && typeof input === "object" ? input as Record<string, unknown> : {};
    const shortcut = normalizeVoiceInputShortcut(typeof record.shortcut === "string" ? record.shortcut : "");
    if (!shortcut) return Promise.reject(new Error("\u8bed\u97f3\u8f93\u5165\u5feb\u6377\u952e\u65e0\u6548\u3002"));

    const next = { shortcut, configured: true };
    const operation = writeQueue.then(async () => {
      await fs.mkdir(path.dirname(settingsPath), { recursive: true });
      await writeTextFileAtomically(settingsPath, `${JSON.stringify({ shortcut }, null, 2)}\n`);
      return next;
    });
    writeQueue = operation.then(() => undefined, () => undefined);
    return operation;
  }

  return { read, save };
}
