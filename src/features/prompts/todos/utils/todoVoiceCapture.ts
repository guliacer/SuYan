/**
 * 把麦克风录音转成 16kHz 单声道 PCM WAV，供主进程本地 ASR 使用。
 *
 * 这里刻意不用 `ScriptProcessorNode`：它已被废弃，且 `disconnect()` 与
 * `AudioContext.close()` 的时序在 Windows 上会让渲染进程崩掉（表现为点“结束”就闪退）。
 * 改为 MediaRecorder 录音 + `decodeAudioData` + OfflineAudioContext 重采样，
 * 全程只用稳定 API，拆除顺序也简单。
 */
export type TodoVoiceCapture = {
  stop: () => Promise<Uint8Array>;
  cancel: () => void;
};

const TARGET_SAMPLE_RATE = 16000;

export function calculateVoiceInputLevel(samples: ArrayLike<number>): number {
  if (samples.length === 0) return 0;
  let sumSquares = 0;
  for (let index = 0; index < samples.length; index += 1) {
    const amplitude = ((samples[index] ?? 128) - 128) / 128;
    sumSquares += amplitude * amplitude;
  }
  return Math.min(1, Math.sqrt(sumSquares / samples.length) * 4);
}

function monitorVoiceInputLevel(stream: MediaStream, onLevel?: (level: number) => void): () => void {
  if (!onLevel || typeof window === "undefined" || typeof window.requestAnimationFrame !== "function") return () => undefined;

  let context: AudioContext | null = null;
  let source: MediaStreamAudioSourceNode | null = null;
  let analyser: AnalyserNode | null = null;
  let frame = 0;
  let active = true;

  const stop = () => {
    if (!active) return;
    active = false;
    window.cancelAnimationFrame(frame);
    try { source?.disconnect(); } catch { /* 忽略已断开的音频节点。 */ }
    try { analyser?.disconnect(); } catch { /* 忽略已断开的音频节点。 */ }
    if (context && context.state !== "closed") void context.close().catch(() => undefined);
    onLevel?.(0);
  };

  try {
    context = new AudioContext();
    source = context.createMediaStreamSource(stream);
    analyser = context.createAnalyser();
    analyser.fftSize = 256;
    source.connect(analyser);
    void context.resume().catch(() => undefined);

    const samples = new Uint8Array(analyser.fftSize);
    let lastUpdate = 0;
    const update = (timestamp: number) => {
      if (!active || !analyser) return;
      analyser.getByteTimeDomainData(samples);
      if (timestamp - lastUpdate >= 60) {
        onLevel(calculateVoiceInputLevel(samples));
        lastUpdate = timestamp;
      }
      frame = window.requestAnimationFrame(update);
    };
    frame = window.requestAnimationFrame(update);
  } catch {
    stop();
    return () => undefined;
  }

  return stop;
}

function pickRecorderMimeType(): string | undefined {
  if (typeof MediaRecorder === "undefined") return undefined;
  const candidates = ["audio/webm;codecs=opus", "audio/webm", "audio/ogg;codecs=opus", "audio/mp4"];
  return candidates.find((type) => MediaRecorder.isTypeSupported(type));
}

export async function startTodoVoiceCapture(onInputLevel?: (level: number) => void): Promise<TodoVoiceCapture> {
  if (typeof MediaRecorder === "undefined") {
    throw new Error("当前环境不支持录音。");
  }
  const stream = await navigator.mediaDevices.getUserMedia({
    audio: {
      channelCount: 1,
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true,
    },
  });

  const mimeType = pickRecorderMimeType();
  const recorder = new MediaRecorder(stream, mimeType ? { mimeType } : undefined);
  const chunks: Blob[] = [];
  recorder.ondataavailable = (event) => {
    if (event.data && event.data.size > 0) chunks.push(event.data);
  };
  recorder.start(250);

  let settled = false;
  const stopMonitoring = monitorVoiceInputLevel(stream, onInputLevel);
  const releaseStream = () => {
    for (const track of stream.getTracks()) {
      try {
        track.stop();
      } catch {
        // 轨道可能已被系统回收，忽略。
      }
    }
  };

  const stopRecorder = () =>
    new Promise<void>((resolve) => {
      if (recorder.state === "inactive") {
        resolve();
        return;
      }
      recorder.onstop = () => resolve();
      try {
        recorder.stop();
      } catch {
        resolve();
      }
    });

  return {
    stop: async () => {
      if (settled) return new Uint8Array();
      settled = true;
      stopMonitoring();
      await stopRecorder();
      releaseStream();
      const blob = new Blob(chunks, { type: recorder.mimeType || "audio/webm" });
      chunks.length = 0;
      if (blob.size === 0) return new Uint8Array();
      const samples = await decodeToMono16k(await blob.arrayBuffer());
      if (samples.length === 0) return new Uint8Array();
      const trimmed = trimSilence(samples);
      if (trimmed.length === 0) return new Uint8Array();
      return encodeTodoVoiceWav(trimmed, TARGET_SAMPLE_RATE);
    },
    cancel: () => {
      settled = true;
      chunks.length = 0;
      stopMonitoring();
      recorder.onstop = null;
      try {
        if (recorder.state !== "inactive") recorder.stop();
      } catch {
        // 忽略：已经停了。
      }
      releaseStream();
    },
  };
}

/** 解码录音并按 16kHz 单声道重采样；采样率已经对得上时直接取第一声道。 */
async function decodeToMono16k(data: ArrayBuffer): Promise<Float32Array> {
  if (data.byteLength === 0) return new Float32Array(0);
  const decodeContext = new AudioContext();
  let decoded: AudioBuffer;
  try {
    decoded = await decodeContext.decodeAudioData(data.slice(0));
  } finally {
    void decodeContext.close().catch(() => undefined);
  }
  if (decoded.sampleRate === TARGET_SAMPLE_RATE) {
    return new Float32Array(decoded.getChannelData(0));
  }
  const frames = Math.max(1, Math.ceil(decoded.duration * TARGET_SAMPLE_RATE));
  const offline = new OfflineAudioContext(1, frames, TARGET_SAMPLE_RATE);
  const source = offline.createBufferSource();
  source.buffer = decoded;
  source.connect(offline.destination);
  source.start(0);
  const rendered = await offline.startRendering();
  return new Float32Array(rendered.getChannelData(0));
}

function trimSilence(samples: Float32Array): Float32Array {
  let start = 0;
  let end = samples.length - 1;
  while (start < end && Math.abs(samples[start]) < 0.012) start += 1;
  while (end > start && Math.abs(samples[end]) < 0.012) end -= 1;
  if (end <= start) return new Float32Array(0);
  return samples.slice(start, end + 1);
}

function encodeTodoVoiceWav(samples: Float32Array, sampleRate: number): Uint8Array {
  const bytesPerSample = 2;
  const dataSize = samples.length * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);
  const writeText = (offset: number, text: string) => {
    for (let index = 0; index < text.length; index += 1) view.setUint8(offset + index, text.charCodeAt(index));
  };

  writeText(0, "RIFF");
  view.setUint32(4, 36 + dataSize, true);
  writeText(8, "WAVE");
  writeText(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * bytesPerSample, true);
  view.setUint16(32, bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeText(36, "data");
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (const sample of samples) {
    const clamped = Math.max(-1, Math.min(1, sample));
    view.setInt16(offset, clamped < 0 ? clamped * 0x8000 : clamped * 0x7fff, true);
    offset += bytesPerSample;
  }
  return new Uint8Array(buffer);
}
