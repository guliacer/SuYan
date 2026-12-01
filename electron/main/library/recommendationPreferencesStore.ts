import { app } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { RecommendationPreferences } from "../../../src/types/suyanApi";
import { writeTextFileAtomically } from "./libraryJsonPersistence";

const settingsFileName = "recommendation-preferences.json";
let writeQueue: Promise<unknown> = Promise.resolve();

export const defaultRecommendationPreferences: RecommendationPreferences = { hiddenUrls: [] };

export function normalizeRecommendationPreferences(input: unknown): RecommendationPreferences {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    return { ...defaultRecommendationPreferences };
  }

  const values = (input as Record<string, unknown>).hiddenUrls;
  if (!Array.isArray(values)) {
    return { ...defaultRecommendationPreferences };
  }

  const hiddenUrls = [...new Set(values.flatMap((value) => {
    if (typeof value !== "string") return [];
    const url = value.trim();
    if (!url || url.length > 2048) return [];
    try {
      const parsed = new URL(url);
      return parsed.protocol === "http:" || parsed.protocol === "https:" ? [url] : [];
    } catch {
      return [];
    }
  }))];

  return { hiddenUrls };
}

export async function readRecommendationPreferences(): Promise<RecommendationPreferences> {
  let content: string;
  try {
    content = await fs.readFile(getSettingsPath(), "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      return { ...defaultRecommendationPreferences };
    }
    throw error;
  }

  try {
    return normalizeRecommendationPreferences(JSON.parse(content));
  } catch {
    return { ...defaultRecommendationPreferences };
  }
}

export function writeRecommendationPreferences(input: unknown): Promise<RecommendationPreferences> {
  const preferences = normalizeRecommendationPreferences(input);
  const task = writeQueue.then(async () => {
    await writeTextFileAtomically(
      getSettingsPath(),
      JSON.stringify({ schemaVersion: 1, ...preferences }, null, 2) + "\n",
    );
    return preferences;
  });
  writeQueue = task.catch(() => undefined);
  return task;
}

function getSettingsPath(): string {
  return path.join(app.getPath("appData"), "SuYan", settingsFileName);
}
