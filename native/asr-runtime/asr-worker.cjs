// 素言本地语音识别子进程（Electron utilityProcess 专用，纯 CJS，不参与 TS 构建）。
//
// 为什么要单独一个进程：
// 1) sherpa-onnx 是原生模块，识别过程中一旦踩到边界条件会直接崩掉宿主进程；
//    放在 utilityProcess 里，最坏情况只是这个子进程退出，主窗口和渲染进程不受影响。
// 2) sherpa 自带的 readWave 会返回 V8 external ArrayBuffer，Electron 下直接抛
//    "External buffers are not allowed"，所以 WAV 解析自己用 Buffer 做，只把普通
//    Float32Array 交给原生层。
const path = require("node:path");

/** 极简 WAV 解析：只支持 16-bit / 32-bit float 的 PCM，足够覆盖我们自己的录音与常见素材。 */
function readWavSamples(filePath) {
  const fs = require("node:fs");
  const buf = fs.readFileSync(filePath);
  if (buf.length < 44) throw new Error("录音数据过短");

  let offset = 12;
  let dataOffset = -1;
  let dataSize = 0;
  let sampleRate = 0;
  let channels = 1;
  let bitsPerSample = 16;
  let format = 1;

  while (offset + 8 <= buf.length) {
    const id = buf.toString("ascii", offset, offset + 4);
    const size = buf.readUInt32LE(offset + 4);
    const body = offset + 8;
    if (body + size > buf.length) break;
    if (id === "fmt ") {
      format = buf.readUInt16LE(body);
      channels = buf.readUInt16LE(body + 2) || 1;
      sampleRate = buf.readUInt32LE(body + 4);
      bitsPerSample = buf.readUInt16LE(body + 14) || 16;
    } else if (id === "data") {
      dataOffset = body;
      dataSize = size;
      break;
    }
    offset = body + size + (size % 2);
  }

  if (dataOffset < 0 || !sampleRate) throw new Error("录音格式无法解析");
  const bytesPerSample = bitsPerSample / 8;
  const frames = Math.floor(dataSize / bytesPerSample / channels);
  if (frames <= 0) throw new Error("录音内容为空");

  const samples = new Float32Array(frames);
  for (let frame = 0; frame < frames; frame += 1) {
    // 多声道直接取第一声道，语音识别只需要单声道。
    const at = dataOffset + frame * bytesPerSample * channels;
    if (bitsPerSample === 16) samples[frame] = buf.readInt16LE(at) / 32768;
    else if (bitsPerSample === 32 && format === 3) samples[frame] = buf.readFloatLE(at);
    else if (bitsPerSample === 32) samples[frame] = buf.readInt32LE(at) / 2147483648;
    else throw new Error(`不支持的位深：${bitsPerSample}`);
  }
  return { samples, sampleRate };
}

/** 模型只在第一次用到时加载，之后复用，避免每次识别都重新读几百 MB 权重。 */
const recognizers = new Map();

function getOnlineRecognizer(sherpa, modelDir) {
  const cached = recognizers.get(`online:${modelDir}`);
  if (cached) return cached;
  const recognizer = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      transducer: {
        encoder: path.join(modelDir, "encoder-epoch-99-avg-1.int8.onnx"),
        decoder: path.join(modelDir, "decoder-epoch-99-avg-1.int8.onnx"),
        joiner: path.join(modelDir, "joiner-epoch-99-avg-1.int8.onnx"),
      },
      tokens: path.join(modelDir, "tokens.txt"),
      numThreads: 2,
      provider: "cpu",
      debug: 0,
    },
  });
  recognizers.set(`online:${modelDir}`, recognizer);
  return recognizer;
}

function getOfflineRecognizer(sherpa, modelDir) {
  const cached = recognizers.get(`offline:${modelDir}`);
  if (cached) return cached;
  const recognizer = new sherpa.OfflineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      zipformerCtc: { model: path.join(modelDir, "model.int8.onnx") },
      tokens: path.join(modelDir, "tokens.txt"),
      numThreads: 2,
      provider: "cpu",
      debug: 0,
    },
  });
  recognizers.set(`offline:${modelDir}`, recognizer);
  return recognizer;
}

function transcribe(sherpa, modelId, modelDir, wavPath) {
  const { samples, sampleRate } = readWavSamples(wavPath);
  if (modelId === "zipformer-ctc-zh-int8-2025") {
    const recognizer = getOfflineRecognizer(sherpa, modelDir);
    const stream = recognizer.createStream();
    stream.acceptWaveform({ sampleRate, samples });
    recognizer.decode(stream);
    const result = recognizer.getResult(stream);
    return result && typeof result.text === "string" ? result.text : "";
  }

  const recognizer = getOnlineRecognizer(sherpa, modelDir);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate, samples });
  // 尾部补 0.4s 静音，让流式模型把最后一个字吐出来。
  stream.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(6400) });
  let guard = 0;
  while (recognizer.isReady(stream) && guard < 200000) {
    recognizer.decode(stream);
    guard += 1;
  }
  const result = recognizer.getResult(stream);
  return result && typeof result.text === "string" ? result.text : "";
}

let sherpaModule = null;

function loadSherpa(runtimeDir) {
  if (!sherpaModule) {
    sherpaModule = require(path.join(runtimeDir, "sherpa-onnx-node"));
  }
  return sherpaModule;
}

process.parentPort.on("message", (event) => {
  const payload = event.data || {};
  const { id, runtimeDir, modelId, modelDir, wavPath } = payload;
  try {
    const sherpa = loadSherpa(runtimeDir);
    const text = transcribe(sherpa, modelId, modelDir, wavPath);
    process.parentPort.postMessage({ id, ok: true, text });
  } catch (error) {
    process.parentPort.postMessage({
      id,
      ok: false,
      message: error instanceof Error ? error.message : String(error),
    });
  }
});
