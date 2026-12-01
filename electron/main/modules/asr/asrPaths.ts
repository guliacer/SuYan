import fs from "node:fs/promises";
import path from "node:path";

import {
  ASR_MODEL_DEFINITIONS,
  getAsrComponentId,
  getAsrModelDir,
  getAsrModelRelativeDir,
  type AsrModelId,
} from "./asrModelCatalog";

/**
 * 语音模型的组件根目录候选（按优先级，去重）。
 *
 * 三种分发形态下 `<data>` 不在同一个地方，模型必须三处都能认：
 * 1. 安装版 / 免安装解压版：`<安装目录>\data`，与 userData 同处一地；
 * 2. 单文件便携版（electron-builder portable）：程序被解压到临时目录运行，
 *    随包分发的 `data\components` 在临时目录里，而 userData 指向
 *    `PORTABLE_EXECUTABLE_DIR\data`（用户真正看到的那个文件夹）；
 * 3. 开发 / 本地迭代：`release\win-unpacked\data`。
 *
 * 用户把模型丢进任意一处（随包目录或数据目录）都应被识别，
 * 因此这里不做“单一根目录”假设，而是按顺序找第一个可用的。
 */
export type AsrRootOptions = {
  /** 可执行文件所在目录；默认取 process.execPath 的目录，测试可注入。 */
  execDir?: string;
  /** 单文件便携版的真实目录；默认读 PORTABLE_EXECUTABLE_DIR。 */
  portableDir?: string;
};

function resolveRootOptions(options: AsrRootOptions = {}): { execDir: string; portableDir: string | null } {
  return {
    execDir: options.execDir ?? path.dirname(process.execPath),
    portableDir:
      options.portableDir ?? (process.env.PORTABLE_EXECUTABLE_DIR?.trim() || null),
  };
}

function dedupe(dirs: string[]): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const dir of dirs) {
    const resolved = path.resolve(dir);
    if (seen.has(resolved)) continue;
    seen.add(resolved);
    result.push(resolved);
  }
  return result;
}

export function resolveAsrComponentRoots(userDataDir: string, options: AsrRootOptions = {}): string[] {
  const { execDir, portableDir } = resolveRootOptions(options);
  const candidates: string[] = [
    // 主数据目录：安装版 / 解压版就是 <安装目录>\data，也是用户手动放置最直观的位置。
    path.join(userDataDir, "components"),
    // 可执行文件旁边的 data\components（随包分发的模型）。
    path.join(execDir, "data", "components"),
  ];
  // 单文件便携版：真实便携目录，与临时解压目录不同。
  if (portableDir) {
    candidates.push(path.join(portableDir, "data", "components"));
  }
  return dedupe(candidates);
}

/** 某个模型在所有候选根目录下的可能位置。 */
export function getAsrModelDirCandidates(
  userDataDir: string,
  modelId: AsrModelId,
  options: AsrRootOptions = {},
): string[] {
  return resolveAsrComponentRoots(userDataDir, options).map((root) =>
    path.join(root, getAsrModelRelativeDir(modelId)),
  );
}

/** 收件目录候选：同样要覆盖便携版与安装版两种数据根。 */
export function getAsrDropboxDirCandidates(
  userDataDir: string,
  options: AsrRootOptions = {},
): string[] {
  const { execDir, portableDir } = resolveRootOptions(options);
  const candidates: string[] = [
    path.join(userDataDir, "model-dropbox", "asr"),
    path.join(execDir, "data", "model-dropbox", "asr"),
  ];
  if (portableDir) {
    candidates.push(path.join(portableDir, "data", "model-dropbox", "asr"));
  }
  return dedupe(candidates);
}

async function hasAllModelFiles(dir: string, modelId: AsrModelId): Promise<boolean> {
  for (const file of ASR_MODEL_DEFINITIONS[modelId].files) {
    try {
      const stat = await fs.stat(path.join(dir, file.name));
      if (!stat.isFile() || stat.size === 0) return false;
    } catch {
      return false;
    }
  }
  return true;
}

/** 找到该模型实际可用的目录；找不到返回 null。 */
export async function findInstalledAsrModelDir(
  userDataDir: string,
  modelId: AsrModelId,
  options: AsrRootOptions = {},
): Promise<string | null> {
  for (const dir of getAsrModelDirCandidates(userDataDir, modelId, options)) {
    if (await hasAllModelFiles(dir, modelId)) return dir;
  }
  return null;
}

/** 该模型在哪些候选位置存在（用于删除时清干净，避免删了用户目录却仍命中随包目录）。 */
export async function findExistingAsrModelDirs(
  userDataDir: string,
  modelId: AsrModelId,
  options: AsrRootOptions = {},
): Promise<string[]> {
  const existing: string[] = [];
  for (const dir of getAsrModelDirCandidates(userDataDir, modelId, options)) {
    try {
      const stat = await fs.stat(dir);
      if (stat.isDirectory()) existing.push(dir);
    } catch {
      // 不存在就跳过。
    }
  }
  return existing;
}

/** 组件目录（components/asr-<id>）在各根目录下的位置，删除时按目录整体清理。 */
export function getAsrComponentDirCandidates(
  userDataDir: string,
  modelId: AsrModelId,
  options: AsrRootOptions = {},
): string[] {
  return resolveAsrComponentRoots(userDataDir, options).map((root) => path.join(root, getAsrComponentId(modelId)));
}

/** 主数据目录下的模型路径：UI 展示、安装落盘都以它为准。 */
export function getPrimaryAsrModelDir(userDataDir: string, modelId: AsrModelId): string {
  return getAsrModelDir(userDataDir, modelId);
}
