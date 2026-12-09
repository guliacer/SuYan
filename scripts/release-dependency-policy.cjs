// One release policy shared by development packaging, full staging and archive verification.
const BUNDLED_ASR_MODEL_ID = "zipformer-14m-int8";
const BUNDLED_ASR_COMPONENTS = [{ id: "asr-" + BUNDLED_ASR_MODEL_ID, version: "1.0.0", platform: "win32-x64" }];
const FULL_DEPENDENCY_GROUPS = [
  { id: "ffmpeg", label: "FFmpeg", componentId: "ffmpeg" },
  { id: "sharp", label: "sharp + libvips", componentId: null },
  { id: "nsfw", label: "NSFW + ONNX Runtime", componentId: "nsfw-runtime" },
  { id: "real-cugan", label: "Real-CUGAN", componentId: "upscale-cugan" },
  { id: "real-esrgan", label: "Real-ESRGAN", componentId: "upscale-realesrgan" },
  { id: "asr", label: "sherpa-onnx (Zipformer 14M int8)", componentId: "asr-" + BUNDLED_ASR_MODEL_ID },
];
module.exports = { BUNDLED_ASR_MODEL_ID, BUNDLED_ASR_COMPONENTS, FULL_DEPENDENCY_GROUPS };
