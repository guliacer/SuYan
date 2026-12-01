/** 语音输入的最小浏览器契约：Chromium / Safari 的实现差异都收敛在这里。 */
export type TodoSpeechRecognition = {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: SpeechRecognitionEvent) => void) | null;
  onerror: ((event: Event & { error?: string }) => void) | null;
  onend: (() => void) | null;
};

type VoiceWindow = Window & {
  SpeechRecognition?: new () => TodoSpeechRecognition;
  webkitSpeechRecognition?: new () => TodoSpeechRecognition;
};

export function createTodoSpeechRecognition(): TodoSpeechRecognition | null {
  if (typeof window === "undefined") return null;
  const scope = window as VoiceWindow;
  const Recognition = scope.SpeechRecognition ?? scope.webkitSpeechRecognition;
  if (!Recognition) return null;

  const recognition = new Recognition();
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  return recognition;
}

/** 把识别结果接到已输入内容后面，避免覆盖用户已经打好的文字。 */
export function joinTodoVoiceText(base: string, recognized: string, interim = "", english = false): string {
  const finalText = `${recognized}${interim}`.trim();
  if (!finalText) return base;
  const prefix = base;
  if (!prefix.trim()) return finalText;
  if (/[，。！？、；：,.!?;:\s]$/u.test(prefix)) return `${prefix}${finalText}`;
  return `${prefix.trimEnd()}${english ? ", " : "，"}${finalText}`;
}

/** 麦克风识别结果规整：去掉口水词、修掉热词被插入空格、补句末标点。 */
export function postProcessTodoVoiceText(text: string, vocabulary: readonly string[] = [], english = false): string {
  let cleaned = text.replace(/\s+/gu, " ").trim();
  if (!cleaned) return "";
  cleaned = cleaned.replace(/^(?:嗯|呃|额|那个|就是说|然后)[，,、\s]*/u, "");
  if (!cleaned) return "";

  for (const rawTerm of vocabulary) {
    const term = rawTerm.trim();
    const compact = term.replace(/\s+/gu, "");
    if (compact.length < 2 || compact.length > 16) continue;
    const pattern = new RegExp(Array.from(compact).map((char) => escapeRegExp(char)).join("\\s*"), "giu");
    cleaned = cleaned.replace(pattern, term);
  }

  if (cleaned.length >= 12 && !/[。！？!?.,，；;：:]$/u.test(cleaned)) {
    cleaned += english ? "." : "。";
  }
  return cleaned;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/gu, "\\$&");
}

/** 把浏览器错误码转成可直接走统一语言层的文案键。 */
export function todoVoiceErrorKey(code: string | undefined): string {
  switch (code) {
    case "not-allowed":
    case "service-not-allowed":
      return "语音输入被拒绝，请在系统设置中允许使用麦克风。";
    case "audio-capture":
      return "没有找到可用的麦克风。";
    case "no-speech":
      return "没有识别到语音，请再说一次或直接输入。";
    case "network":
      return "语音识别服务暂时不可用，请检查网络后重试。";
    case "aborted":
      return "";
    default:
      return "语音输入暂时不可用，请手动输入。";
  }
}
