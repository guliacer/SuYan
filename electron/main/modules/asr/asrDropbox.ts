import fs from "node:fs/promises";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  ASR_COMPONENT_PLATFORM,
  ASR_COMPONENT_VERSION,
  ASR_MODEL_DEFINITIONS,
  getAsrModelDir,
  isAsrModelId,
  type AsrModelId,
} from "./asrModelCatalog";
import { installAsrModelFromArtifacts, isAsrModelInstalled } from "./asrInstaller";
import { getAsrDropboxDirCandidates } from "./asrPaths";

/** 语音模型收件目录：和超分模型的收件目录同一套用法，便携版/安装版都会扫。 */
export function getAsrDropboxDir(userDataDir: string): string {
  return path.join(userDataDir, "model-dropbox", "asr");
}

const DROPBOX_README = `把语音模型放进这个文件夹，应用会自动安装并启用。

两种放法都行：
1. 新建一个文件夹（名字随意），把模型文件直接放进去：
   - Zipformer 14M：encoder-epoch-99-avg-1.int8.onnx、decoder-epoch-99-avg-1.int8.onnx、
     joiner-epoch-99-avg-1.int8.onnx、tokens.txt
   - Zipformer CTC 2025：model.int8.onnx、tokens.txt、bbpe.model
2. 新建一个文件夹，把离线三件套放进去：manifest.json、manifest.json.sig、.zip

放好后回到应用打开「模块管理」，或重启应用，即可看到已安装。
安装成功的文件夹会被改名为「<名字>.已安装」，可以自行删除。
`;

export async function ensureAsrDropboxDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const readme = path.join(dir, "放这里就行.txt");
  try {
    await fs.access(readme);
  } catch {
    await fs.writeFile(readme, DROPBOX_README, "utf8");
  }
}

async function walkFiles(dir: string): Promise<string[]> {
  const entries = await fs.readdir(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...(await walkFiles(full)));
    } else if (entry.isFile()) {
      files.push(full);
    }
  }
  return files;
}

/** 从文件名反推是哪个模型，这样用户不用记文件夹该叫什么。 */
function inferModelId(files: string[]): AsrModelId | null {
  const names = new Set(files.map((file) => path.basename(file).toLowerCase()));
  if (names.has("encoder-epoch-99-avg-1.int8.onnx")) return "zipformer-14m-int8";
  if (names.has("model.int8.onnx")) return "zipformer-ctc-zh-int8-2025";
  return null;
}

/** 三件套离线包看不出模型文件（都在 zip 里），改从清单的 componentId 反推。 */
function modelIdFromManifest(manifestPath: string): AsrModelId | null {
  try {
    const parsed = JSON.parse(readFileSync(manifestPath, "utf8")) as { componentId?: unknown };
    const id = typeof parsed.componentId === "string" ? parsed.componentId.replace(/^asr-/u, "") : "";
    return isAsrModelId(id) ? id : null;
  } catch {
    return null;
  }
}

/** 直接拷贝模型文件：校验文件齐全后落盘，并写 current.json 标记已安装。 */
async function installRawModelFiles(
  userDataDir: string,
  modelId: AsrModelId,
  files: string[],
): Promise<void> {
  const target = getAsrModelDir(userDataDir, modelId);
  const expected = ASR_MODEL_DEFINITIONS[modelId].files.map((file) => file.name);
  const byName = new Map(files.map((file) => [path.basename(file).toLowerCase(), file]));
  const missing = expected.filter((name) => !byName.has(name.toLowerCase()));
  if (missing.length > 0) {
    throw new Error(`缺少文件：${missing.join("、")}`);
  }
  await fs.mkdir(target, { recursive: true });
  for (const name of expected) {
    await fs.copyFile(byName.get(name.toLowerCase()) as string, path.join(target, name));
  }
  await fs.writeFile(
    path.join(userDataDir, "components", `asr-${modelId}`, "current.json"),
    `${JSON.stringify({ version: ASR_COMPONENT_VERSION, platform: ASR_COMPONENT_PLATFORM, installedAt: new Date().toISOString() }, null, 2)}\n`,
    "utf8",
  );
}

export type AsrDropboxScanResult = {
  installed: AsrModelId[];
  rejected: Array<{ name: string; reason: string }>;
};

/**
 * 扫描收件目录并自动安装。启动时与打开模块管理时各跑一次，
 * 用户丢完文件不用再做任何操作。
 */
export async function scanAsrDropbox(userDataDir: string): Promise<AsrDropboxScanResult> {
  const result: AsrDropboxScanResult = { installed: [], rejected: [] };
  // 便携版、安装版、单文件便携版的数据根目录不同，每个都扫一遍。
  for (const dropboxDir of getAsrDropboxDirCandidates(userDataDir)) {
    await scanOneDropboxDir(userDataDir, dropboxDir, result);
  }
  return result;
}

async function scanOneDropboxDir(
  userDataDir: string,
  dropboxDir: string,
  result: AsrDropboxScanResult,
): Promise<void> {
  // 先建好目录和说明文件，用户打开「模块管理」就能看到该往哪放。
  await ensureAsrDropboxDir(dropboxDir).catch(() => undefined);
  let entries: Array<{ name: string; isDirectory: () => boolean }>;
  try {
    entries = await fs.readdir(dropboxDir, { withFileTypes: true });
  } catch {
    return;
  }

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const folder = path.join(dropboxDir, entry.name);
    if (entry.name.endsWith(".已安装")) continue;

    let files: string[];
    try {
      files = await walkFiles(folder);
    } catch {
      continue;
    }
    if (files.length === 0) continue;

    try {
      const lower = files.map((file) => path.basename(file).toLowerCase());
      const manifest = files[lower.indexOf("manifest.json")];
      const signature = files[lower.indexOf("manifest.json.sig")];
      const zip = files[lower.findIndex((name) => name.endsWith(".zip"))];
      const modelId = isAsrModelId(entry.name)
        ? entry.name
        : (manifest ? modelIdFromManifest(manifest) : null) ?? inferModelId(files);

      if (!modelId) {
        result.rejected.push({ name: entry.name, reason: "无法识别是哪个模型" });
        continue;
      }

      if (manifest && signature && zip) {
        await installAsrModelFromArtifacts(userDataDir, modelId, [manifest, signature, zip], () => undefined);
      } else {
        await installRawModelFiles(userDataDir, modelId, files);
      }

      if (await isAsrModelInstalled(userDataDir, modelId)) {
        result.installed.push(modelId);
        // 改名避免重复安装；用户想删自己删。
        await fs.rename(folder, `${folder}.已安装`).catch(() => undefined);
      } else {
        result.rejected.push({ name: entry.name, reason: "安装后自检未通过" });
      }
    } catch (error) {
      result.rejected.push({
        name: entry.name,
        reason: error instanceof Error ? error.message : String(error),
      });
    }
  }
}
