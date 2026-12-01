import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_ASR_MODEL_ID, ASR_MODEL_IDS, type AsrModelId } from "./asrModelCatalog";

type AsrSettings = { modelId: AsrModelId };

export function getAsrSettingsPath(userDataDir: string): string {
  return path.join(userDataDir, "library", "asr-settings.json");
}

export async function readSelectedAsrModel(userDataDir: string): Promise<AsrModelId> {
  try {
    const raw = await fs.readFile(getAsrSettingsPath(userDataDir), "utf8");
    const parsed = JSON.parse(raw) as Partial<AsrSettings>;
    if (typeof parsed.modelId === "string" && ASR_MODEL_IDS.includes(parsed.modelId as AsrModelId)) {
      return parsed.modelId as AsrModelId;
    }
  } catch {
    // 首次运行没有配置文件，回落到最小模型。
  }
  return DEFAULT_ASR_MODEL_ID;
}

export async function saveSelectedAsrModel(userDataDir: string, modelId: AsrModelId): Promise<void> {
  const target = getAsrSettingsPath(userDataDir);
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.tmp`;
  await fs.writeFile(temp, `${JSON.stringify({ modelId }, null, 2)}\n`, "utf8");
  await fs.rename(temp, target);
}
