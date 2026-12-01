import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path, { basename } from "node:path";

import {
  ASR_MODEL_DEFINITIONS,
  ASR_COMPONENT_PLATFORM,
  ASR_COMPONENT_VERSION,
  getAsrComponentId,
  getAsrModelDir,
  type AsrModelId,
} from "./asrModelCatalog";
import {
  findInstalledAsrModelDir,
  getAsrComponentDirCandidates,
} from "./asrPaths";
import { COMPONENT_SIGNING_PUBLIC_KEY_PEM } from "../componentConfig";
import {
  createLocalArtifactProvider,
  defaultZipLoader,
  installComponent,
  type InstallPhase,
  type InstallProgress,
} from "../componentInstaller";

export type AsrInstallProgress = { modelId: AsrModelId; percent: number; phase: "download" | "verify" | "done" };
type ProgressReporter = (progress: AsrInstallProgress) => void;

const ASR_COMPONENT_LIMITS = {
  maxArchiveBytes: 512 * 1024 * 1024,
  maxEntryBytes: 512 * 1024 * 1024,
  maxTotalUncompressedBytes: 768 * 1024 * 1024,
  maxEntries: 64,
};

async function platformFetch(url: string): Promise<Response> {
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    const electron = require("electron") as { net?: { fetch?: typeof fetch } } | undefined;
    if (typeof electron?.net?.fetch === "function") {
      return electron.net.fetch(url);
    }
  } catch {
    // 非 Electron 测试环境使用全局 fetch。
  }
  return fetch(url);
}

async function sha256File(filePath: string): Promise<string> {
  const hash = createHash("sha256");
  hash.update(await fs.readFile(filePath));
  return hash.digest("hex");
}

async function downloadFile(url: string, target: string, report: ProgressReporter, modelId: AsrModelId): Promise<void> {
  const response = await platformFetch(url);
  if (!response.ok) {
    throw new Error(`下载失败（HTTP ${response.status}）`);
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  const temp = `${target}.part`;
  const file = await fs.open(temp, "w");
  try {
    const total = Number(response.headers.get("content-length") ?? 0);
    let received = 0;
    const reader = response.body?.getReader();
    if (!reader) {
      await file.writeFile(Buffer.from(await response.arrayBuffer()));
    } else {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        await file.write(Buffer.from(value));
        received += value.byteLength;
        if (total > 0) {
          report({ modelId, percent: Math.min(99, Math.round((received / total) * 99)), phase: "download" });
        }
      }
    }
  } finally {
    await file.close();
  }
  await fs.rename(temp, target);
}

export async function isAsrModelInstalled(userDataDir: string, modelId: AsrModelId): Promise<boolean> {
  // 便携版 / 安装版 / 单文件便携版的数据根目录不同，三处都认。
  return (await findInstalledAsrModelDir(userDataDir, modelId)) !== null;
}

/** 在线下载：逐个文件从官方镜像拉取，按清单中的 SHA-256 校验。 */
export async function installAsrModelFromNetwork(
  userDataDir: string,
  modelId: AsrModelId,
  report: ProgressReporter,
): Promise<void> {
  const definition = ASR_MODEL_DEFINITIONS[modelId];
  const dir = getAsrModelDir(userDataDir, modelId);
  await fs.mkdir(dir, { recursive: true });

  for (const [index, file] of definition.files.entries()) {
    const target = path.join(dir, file.name);
    report({ modelId, percent: Math.round((index / definition.files.length) * 90), phase: "download" });
    await downloadFile(file.url, target, report, modelId);
    report({ modelId, percent: Math.round(((index + 1) / definition.files.length) * 90), phase: "verify" });
    if ((await sha256File(target)) !== file.sha256) {
      await fs.rm(target, { force: true });
      throw new Error(`模型文件校验失败：${file.name}`);
    }
  }
  report({ modelId, percent: 100, phase: "done" });
}

/** 从用户一次选中的 manifest.json + .sig + zip 三件套安装，和 FFmpeg / NSFW 组件完全同一条链路。 */
export async function installAsrModelFromArtifacts(
  userDataDir: string,
  modelId: AsrModelId,
  files: string[],
  report: ProgressReporter,
): Promise<void> {
  const manifestPath = files.find((file) => basename(file).toLowerCase() === "manifest.json");
  const signaturePath = files.find((file) => basename(file).toLowerCase() === "manifest.json.sig");
  const zipPath = files.find((file) => basename(file).toLowerCase().endsWith(".zip"));
  if (!manifestPath || !signaturePath || !zipPath) {
    throw new Error("离线包不完整：请同时选择 manifest.json、manifest.json.sig 和 .zip 三个文件。");
  }

  const phasePercent: Record<InstallPhase, number> = {
    verifying: 10,
    downloading: 30,
    extracting: 70,
    "self-check": 90,
    done: 100,
  };
  const mapProgress: InstallProgress = (phase) => {
    report({ modelId, percent: phasePercent[phase], phase: phase === "done" ? "done" : "verify" });
  };

  await installComponent({
    provider: createLocalArtifactProvider({ manifestPath, signaturePath, zipPath }),
    baseComponentsDir: path.join(userDataDir, "components"),
    publicKeyPem: COMPONENT_SIGNING_PUBLIC_KEY_PEM,
    limits: ASR_COMPONENT_LIMITS,
    loadZip: defaultZipLoader,
    expected: {
      componentId: getAsrComponentId(modelId),
      version: ASR_COMPONENT_VERSION,
      platform: ASR_COMPONENT_PLATFORM,
    },
    onProgress: mapProgress,
    selfCheck: async (dir) => {
      for (const file of ASR_MODEL_DEFINITIONS[modelId].files) {
        try {
          await fs.access(path.join(dir, file.name));
        } catch {
          return false;
        }
      }
      return true;
    },
  });
  report({ modelId, percent: 100, phase: "done" });
}

export async function removeAsrModel(userDataDir: string, modelId: AsrModelId): Promise<void> {
  // 只删一个根目录的话，另一个根目录里还有副本，界面会立刻变回「已安装」。
  for (const dir of getAsrComponentDirCandidates(userDataDir, modelId)) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined);
  }
}
