import { app } from "electron";
import fs from "node:fs";
import fsp from "node:fs/promises";
import path from "node:path";
import { randomUUID } from "node:crypto";
import type { AppUpdatePreferences } from "../../../src/types/suyanApi";
import { logger } from "../appLogger";

const settingsFileName = "update-preferences.json";
let writeQueue: Promise<unknown> = Promise.resolve();
export const defaultAppUpdatePreferences: AppUpdatePreferences = { automaticCheck: true, ignoredVersion: null };

export function readAppUpdatePreferences(): AppUpdatePreferences {
  let input: unknown;
  try {
    input = JSON.parse(fs.readFileSync(getSettingsPath(), "utf8"));
  } catch {
    return { ...defaultAppUpdatePreferences };
  }
  const preferences = normalizeAppUpdatePreferences(input);
  // A historical global opt-out must not suppress all future releases.
  if (input && typeof input === "object" && (input as Record<string, unknown>).automaticCheck === false) {
    const settingsPath = getSettingsPath();
    const temporaryPath = settingsPath + "." + randomUUID() + ".tmp";
    try {
      fs.writeFileSync(temporaryPath, JSON.stringify(preferences, null, 2) + "\n", "utf8");
      fs.renameSync(temporaryPath, settingsPath);
      logger.info("main", "update-preferences:legacy-opt-out-restored");
    } catch {
      try { fs.unlinkSync(temporaryPath); } catch { /* The canonical in-memory policy remains active. */ }
      logger.warn("main", "update-preferences:migration-failed", { code: "UPDATE_PREFERENCES_MIGRATION_FAILED" });
    }
  }
  return preferences;
}

export function writeAppUpdatePreferences(input: unknown): Promise<AppUpdatePreferences> {
  const preferences = normalizeAppUpdatePreferences(input);
  const task = writeQueue.then(async () => {
    const settingsPath = getSettingsPath();
    const temporaryPath = settingsPath + "." + randomUUID() + ".tmp";
    await fsp.mkdir(path.dirname(settingsPath), { recursive: true });
    try {
      await fsp.writeFile(temporaryPath, JSON.stringify(preferences, null, 2) + "\n", "utf8");
      await fsp.rename(temporaryPath, settingsPath);
    } catch (error) {
      await fsp.unlink(temporaryPath).catch(() => {});
      throw error;
    }
    logger.info("main", "update-preferences:saved", { automaticCheck: true, ignoredVersion: preferences.ignoredVersion });
    return preferences;
  });
  writeQueue = task.catch(() => {});
  return task;
}

export function normalizeAppUpdatePreferences(input: unknown): AppUpdatePreferences {
  if (!input || typeof input !== "object") return { ...defaultAppUpdatePreferences };
  const record = input as Record<string, unknown>;
  const candidate = typeof record.ignoredVersion === "string" ? record.ignoredVersion.trim().replace(/^v/i, "") : "";
  const ignoredVersion = /^\d+\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/.test(candidate) ? candidate : null;
  // Kept in the public JSON/API for older clients, but never configurable to false.
  return { automaticCheck: true, ignoredVersion };
}
function getSettingsPath(): string { return path.join(app.getPath("userData"), settingsFileName); }
