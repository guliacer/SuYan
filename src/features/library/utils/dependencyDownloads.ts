import type { SuyanApi } from "@/types/suyanApi";
import type { BuiltinModuleId } from "./moduleRegistry";
import dependencySources from "../../../../config/dependency-sources.json";

export type DependencySetupKind = "ffmpeg" | "sharp" | "nsfw" | "real-cugan" | "real-esrgan" | "asr";

type DependencySetupItem = {
  id: DependencySetupKind;
  number: string;
  label: string;
  folder: string;
  formats: string;
  description: string;
  moduleId: BuiltinModuleId | null;
};

/** Keep the displayed folder names aligned with the existing drive catalog. */
export const DEPENDENCY_SETUP_ITEMS: readonly DependencySetupItem[] = [
  {
    id: "ffmpeg", number: "01", label: "视频依赖 · FFmpeg", folder: "01-视频依赖-ffmpeg",
    formats: "manifest.json + .sig + .zip", moduleId: "video-runtime",
    description: "视频抽帧与压缩。保留 manifest.json、签名文件和 .zip，点击离线导入。",
  },
  {
    id: "sharp", number: "02", label: "图像依赖 · sharp", folder: "02-图像依赖-sharp",
    formats: "sharp + libvips", moduleId: "image-runtime",
    description: "图像处理随应用内置，无需另装。这里可检查程序文件中的 sharp 是否完整。",
  },
  {
    id: "nsfw", number: "03", label: "本地 NSFW 识别", folder: "03-本地NSFW识别",
    formats: "manifest.json + .sig + .zip", moduleId: "nsfw-runtime",
    description: "本地图片分级。保留 manifest.json、签名文件和 .zip，点击离线导入。",
  },
  {
    id: "real-cugan", number: "04", label: "Real-CUGAN 运行依赖", folder: "04-Real-CUGAN运行依赖",
    formats: ".onnx", moduleId: "real-cugan-runtime",
    description: "动漫与插画超分。把配套 .onnx 文件直接放入超分目录根层，保留原文件名。",
  },
  {
    id: "real-esrgan", number: "05", label: "Real-ESRGAN 运行依赖", folder: "05-Real-ESRGAN运行依赖",
    formats: "realesrgan-ncnn-vulkan-20220424-windows.zip", moduleId: "real-esrgan-runtime",
    description: "照片与通用超分。首次安装放入官方完整 .zip；.bin / .param 散件仅补充模型。",
  },
  {
    id: "asr", number: "06", label: "语音识别 · sherpa-onnx", folder: "06-语音识别依赖-sherpa-onnx",
    formats: "模型文件夹 / 签名三件套", moduleId: null,
    description: "本地语音识别。把模型文件或离线三件套整理成模型文件夹，放入独立语音目录。",
  },
];

/**
 * 依赖地址唯一来源为 config/dependency-sources.json；构建期内联，发布脚本引用同一份。
 * 网盘地址变更时只需更新该 JSON（及 GitHub / R2 上的固定副本），无需重新发版。
 */
export const DEPENDENCY_DOWNLOAD_SOURCES = {
  quark: dependencySources.sources.quark,
  baidu: dependencySources.sources.baidu,
} as const;

export const ONLINE_INSTALL_SOURCE = dependencySources.onlineInstall;
export const DEPENDENCY_FIXED_REFERENCES = dependencySources.fixedReferences;

export type DependencyDownloadSourceId = keyof typeof DEPENDENCY_DOWNLOAD_SOURCES;

/** 外链和剪贴板沿用 preload 白名单，不在渲染层直接调用系统能力。 */
export function openDependencyDownload(
  source: DependencyDownloadSourceId,
  api: Pick<SuyanApi, "openExternalUrl"> = window.suyanApi,
) {
  return api.openExternalUrl(DEPENDENCY_DOWNLOAD_SOURCES[source].url);
}

export function copyBaiduExtractionCode(
  api: Pick<SuyanApi, "writeClipboardText"> = window.suyanApi,
) {
  return api.writeClipboardText(DEPENDENCY_DOWNLOAD_SOURCES.baidu.extractionCode);
}
