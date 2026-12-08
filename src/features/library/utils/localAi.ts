import type { AiProviderSettings } from "../types/ai";

type AiEndpointSettings = Pick<AiProviderSettings, "baseUrl" | "provider">;

export const LOCAL_AI_REQUEST_TIMEOUT_MS = 300_000;
export const LOCAL_AI_THINKING_NOTICE = "正在使用本地模型。建议在 KVMem / Strata 等本地加载引擎中关闭 Thinking / Reasoning；素言请求已附带关闭思考参数。";

export function isLocalAiProvider(settings: AiEndpointSettings | null | undefined): boolean {
  if (!settings) return false;
  if (settings.provider === "ollama") return true;

  try {
    const url = new URL(settings.baseUrl);
    if (url.protocol !== "http:" && url.protocol !== "https:") return false;
    const hostname = url.hostname.toLowerCase().replace(/\.$/, "").replace(/^\[|\]$/g, "");
    if (hostname === "localhost" || hostname.endsWith(".localhost")) return true;
    if (["::", "::1"].includes(hostname) || (hostname.includes(":") && /^(?:fc|fd|fe80:)/.test(hostname))) return true;
    if ([".local", ".lan", ".home", ".internal"].some((suffix) => hostname.endsWith(suffix))) return true;

    const ipv4 = hostname.split(".").map(Number);
    if (ipv4.length === 4 && ipv4.every((part) => Number.isInteger(part) && part >= 0 && part <= 255)) {
      const [first, second] = ipv4;
      return first === 0 || first === 10 || first === 127 ||
        (first === 169 && second === 254) ||
        (first === 172 && second >= 16 && second <= 31) ||
        (first === 192 && second === 168);
    }

    // Single-label hostnames commonly resolve to local model servers on a LAN.
    return !hostname.includes(".") && !hostname.includes(":");
  } catch {
    return false;
  }
}

/** KVMem, Strata, Ollama, and other local runners must not inherit thinking defaults. */
export function getLocalAiThinkingOptions(settings: AiEndpointSettings): {
  reasoning_effort?: "none";
  chat_template_kwargs?: { enable_thinking: false };
} {
  return isLocalAiProvider(settings)
    ? { reasoning_effort: "none", chat_template_kwargs: { enable_thinking: false } }
    : {};
}
