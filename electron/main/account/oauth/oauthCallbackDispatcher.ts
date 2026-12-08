import { createHash } from "node:crypto";
import { IgnoredOAuthCallbackError } from "../errors";
import { StaleTokenRefreshError } from "../tokenManager";
import { isOAuthDeeplink } from "./oauthDeeplink";

/**
 * OAuth 回调可能同时从 second-instance、open-url 和 protocol.handle 到达。
 * 相同回调复用同一个结果；state 的单次消费由 OAuthService 保证。
 * 冲突/无效响应不能占住同一 state 下后来合法回调的派发结果。
 */
export const OAUTH_CALLBACK_DEDUPE_TTL_MS = 10 * 60 * 1000;

export type OAuthCallbackDispatchResult =
  | { status: "succeeded" }
  | { status: "ignored" }
  | { status: "failed"; error: unknown };

export type OAuthCallbackDispatcherOptions = {
  handleCallback: (rawUrl: string) => Promise<unknown>;
  onError?: (error: unknown) => void;
  onSettled?: () => void;
  dedupeTtlMs?: number;
  now?: () => number;
};

type PendingDispatch = {
  expiresAt: number;
  promise: Promise<OAuthCallbackDispatchResult>;
};

export class OAuthCallbackDispatcher {
  private readonly dispatches = new Map<string, PendingDispatch>();
  private readonly dedupeTtlMs: number;
  private readonly now: () => number;

  constructor(private readonly options: OAuthCallbackDispatcherOptions) {
    this.dedupeTtlMs = options.dedupeTtlMs ?? OAUTH_CALLBACK_DEDUPE_TTL_MS;
    this.now = options.now ?? Date.now;
  }

  dispatch(rawUrl: string): Promise<OAuthCallbackDispatchResult> {
    this.pruneExpired();

    const key = getOAuthCallbackDeduplicationKey(rawUrl);
    const existing = this.dispatches.get(key);
    if (existing) {
      return existing.promise;
    }

    const promise = this.process(rawUrl);
    this.dispatches.set(key, {
      expiresAt: this.now() + this.dedupeTtlMs,
      promise,
    });
    return promise;
  }

  /** 仅供测试和应用退出时使用；不影响 OAuth state 的服务端安全校验。 */
  clear(): void {
    this.dispatches.clear();
  }

  private async process(rawUrl: string): Promise<OAuthCallbackDispatchResult> {
    let ignored = false;
    try {
      await this.options.handleCallback(rawUrl);
      return { status: "succeeded" };
    } catch (error) {
      if (error instanceof IgnoredOAuthCallbackError || error instanceof StaleTokenRefreshError) {
        ignored = true;
        return { status: "ignored" };
      }
      this.options.onError?.(error);
      return { status: "failed", error };
    } finally {
      if (!ignored) this.options.onSettled?.();
    }
  }

  private pruneExpired(): void {
    const currentTime = this.now();
    for (const [key, dispatch] of this.dispatches) {
      if (dispatch.expiresAt <= currentTime) {
        this.dispatches.delete(key);
      }
    }
  }
}

export function getOAuthCallbackDeduplicationKey(rawUrl: string): string {
  if (isOAuthDeeplink(rawUrl)) {
    const state = new URL(rawUrl).searchParams.get("state")?.trim();
    if (state) {
      return `state:${state}:response:${createHash("sha256").update(rawUrl).digest("hex")}`;
    }
  }

  // Invalid callbacks and callbacks without state are only coalesced when their
  // complete URL is identical. handleCallback still performs all validation.
  return `url:${rawUrl}`;
}
