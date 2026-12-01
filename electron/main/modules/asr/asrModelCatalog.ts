import path from "node:path";

export const ASR_MODEL_IDS = ["zipformer-14m-int8", "zipformer-ctc-zh-int8-2025"] as const;
export type AsrModelId = (typeof ASR_MODEL_IDS)[number];

export type AsrModelDefinition = {
  id: AsrModelId;
  label: string;
  detail: string;
  kind: "sherpa-online" | "sherpa-offline";
  language: string;
  approxBytes: number;
  files: ReadonlyArray<{
    name: string;
    url: string;
    sha256: string;
  }>;
};

const hf = (repo: string, file: string) => `https://hf-mirror.com/${repo}/resolve/main/${file}`;

export const ASR_MODEL_DEFINITIONS: Record<AsrModelId, AsrModelDefinition> = {
  "zipformer-14m-int8": {
    id: "zipformer-14m-int8",
    label: "Zipformer 14M int8",
    detail: "约 25 MB，中文流式，默认模型",
    kind: "sherpa-online",
    language: "zh-CN",
    approxBytes: 25_400_000,
    files: [
      {
        name: "encoder-epoch-99-avg-1.int8.onnx",
        url: hf("csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23", "encoder-epoch-99-avg-1.int8.onnx"),
        sha256: "1c556ea57cec304e55ec4b72e52c1cc098bb01476ed7d90f3de939fe126487b1",
      },
      {
        name: "decoder-epoch-99-avg-1.int8.onnx",
        url: hf("csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23", "decoder-epoch-99-avg-1.int8.onnx"),
        sha256: "22f123bb8cba9b38974b3df18a3f45e7081f4985ebb2e075d9f21f618c468bbf",
      },
      {
        name: "joiner-epoch-99-avg-1.int8.onnx",
        url: hf("csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23", "joiner-epoch-99-avg-1.int8.onnx"),
        sha256: "a7cf9d82757bdcf786059454495a9ca95e4bd7347f72473fc08d794475c36169",
      },
      {
        name: "tokens.txt",
        url: hf("csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23", "tokens.txt"),
        sha256: "8b294db9045d6e5f94647f4c1eec1af4da143a75053c399611444b378ff966ac",
      },
    ],
  },
  "zipformer-ctc-zh-int8-2025": {
    id: "zipformer-ctc-zh-int8-2025",
    label: "Zipformer CTC zh int8 2025",
    detail: "约 350 MB，中文整段识别，准确率更高",
    kind: "sherpa-offline",
    language: "zh-CN",
    approxBytes: 367_000_000,
    files: [
      {
        name: "model.int8.onnx",
        url: hf("csukuangfj/sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03", "model.int8.onnx"),
        sha256: "e291b9c468b651e2697caa09bc684326c3addc6a019e78eb537cfd1a8248ca07",
      },
      {
        name: "tokens.txt",
        url: hf("csukuangfj/sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03", "tokens.txt"),
        sha256: "6fed8c6c248516f38e7faa19404b57413e8ce259f1cbc1fa4aebc86eac32fdfd",
      },
      {
        name: "bbpe.model",
        url: hf("csukuangfj/sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03", "bbpe.model"),
        sha256: "503204e0690eff065e30d0e01898c9ab06d0e6dc376a741eb6846198f95b2f82",
      },
    ],
  },
};

export const DEFAULT_ASR_MODEL_ID: AsrModelId = "zipformer-14m-int8";
export const ASR_COMPONENT_VERSION = "1.0.0";
export const ASR_COMPONENT_PLATFORM = "win32-x64";

export function getAsrComponentId(modelId: AsrModelId): string {
  return `asr-${modelId}`;
}

export function isAsrModelId(value: unknown): value is AsrModelId {
  return typeof value === "string" && (ASR_MODEL_IDS as readonly string[]).includes(value);
}

export function getAsrModelDir(userDataDir: string, id: AsrModelId): string {
  return path.join(userDataDir, "components", getAsrModelRelativeDir(id));
}

/** 相对 components 根目录的模型路径：<componentId>/<version>/<platform>。 */
export function getAsrModelRelativeDir(id: AsrModelId): string {
  return path.join(getAsrComponentId(id), ASR_COMPONENT_VERSION, ASR_COMPONENT_PLATFORM);
}

export function getAsrModelFilePath(userDataDir: string, id: AsrModelId, fileName: string): string {
  return path.join(getAsrModelDir(userDataDir, id), fileName);
}
