import path from "node:path";

import type { AsrModelId } from "./asrModelCatalog";
import { findInstalledAsrModelDir } from "./asrPaths";

type UtilityProcessLike = {
  postMessage: (message: unknown) => void;
  on: (event: string, listener: (...args: unknown[]) => void) => void;
  kill: () => void;
};

type PendingRequest = {
  resolve: (text: string) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
};

function resolveRuntimeDir(): string {
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const electron = require("electron") as { app?: { isPackaged: boolean; getAppPath: () => string } } | undefined;
  if (electron?.app?.isPackaged) {
    return path.join(process.resourcesPath, "asr-runtime");
  }
  return path.join(electron?.app?.getAppPath() ?? process.cwd(), "native", "asr-runtime");
}

/** 单次识别的最长等待：离线模型首次加载 350MB 权重会慢一些，留足余量。 */
const TRANSCRIBE_TIMEOUT_MS = 90_000;

let worker: UtilityProcessLike | null = null;
const pending = new Map<number, PendingRequest>();
let nextRequestId = 1;

function disposeWorker(reason: string): void {
  const current = worker;
  worker = null;
  for (const [id, request] of pending) {
    clearTimeout(request.timer);
    request.reject(new Error(reason));
    pending.delete(id);
  }
  if (current) {
    try {
      current.kill();
    } catch {
      // 子进程可能已经退出，忽略。
    }
  }
}

function ensureWorker(): UtilityProcessLike {
  if (worker) return worker;
  // eslint-disable-next-line @typescript-eslint/no-var-requires
  const { utilityProcess } = require("electron") as {
    utilityProcess?: { fork: (modulePath: string, args?: string[], options?: Record<string, unknown>) => UtilityProcessLike };
  };
  if (!utilityProcess?.fork) {
    throw new Error("当前运行环境不支持语音识别子进程。");
  }
  const workerPath = path.join(resolveRuntimeDir(), "asr-worker.cjs");
  const child = utilityProcess.fork(workerPath, [], { serviceName: "suyan-asr" });
  child.on("message", (message: unknown) => {
    const payload = message as { id?: unknown; ok?: unknown; text?: unknown; message?: unknown };
    if (typeof payload.id !== "number") return;
    const request = pending.get(payload.id);
    if (!request) return;
    pending.delete(payload.id);
    clearTimeout(request.timer);
    if (payload.ok === true) request.resolve(typeof payload.text === "string" ? payload.text : "");
    else request.reject(new Error(typeof payload.message === "string" ? payload.message : "语音识别失败"));
  });
  child.on("exit", () => {
    // 原生层崩溃会走到这里：只丢弃这一个子进程，下次识别自动重建，主界面不受影响。
    if (worker === child) disposeWorker("语音识别进程已退出，请重试。");
  });
  worker = child;
  return child;
}

/** 通过子进程识别：原生崩溃被隔离在 utilityProcess 内，不会带走主进程。 */
export async function transcribeWithLocalAsrModel(
  userDataDir: string,
  modelId: AsrModelId,
  wavPath: string,
): Promise<string> {
  const child = ensureWorker();
  const id = nextRequestId;
  nextRequestId += 1;
  // 便携版与安装版的数据根目录不同，交给候选解析器找到实际那一份。
  const modelDir = await findInstalledAsrModelDir(userDataDir, modelId);
  if (!modelDir) {
    throw new Error("语音模型尚未安装，请先在「模块管理」中安装。");
  }

  return new Promise<string>((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      disposeWorker("语音识别超时，已重启识别进程。");
      reject(new Error("语音识别超时，请重试。"));
    }, TRANSCRIBE_TIMEOUT_MS);
    pending.set(id, { resolve, reject, timer });
    try {
      child.postMessage({
        id,
        runtimeDir: resolveRuntimeDir(),
        modelId,
        modelDir,
        wavPath,
      });
    } catch (error) {
      pending.delete(id);
      clearTimeout(timer);
      disposeWorker("语音识别进程不可用。");
      reject(error instanceof Error ? error : new Error(String(error)));
    }
  });
}

/** 退出应用时回收子进程。 */
export function shutdownAsrRuntime(): void {
  disposeWorker("应用正在退出。");
}
