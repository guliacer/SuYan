import { app, net, shell } from "electron";
import fs from "node:fs/promises";
import path from "node:path";
import type { LogExportOptions, LogExportResult } from "../logExport";
import { exportLogs } from "../appLogger";
import { getCurrentGalleryAccessToken } from "../account/accountService";
import { AccountError } from "../account/errors";
import { AppError } from "../ipc/errors";
import type {
  FeedbackDraftResult,
  FeedbackInboxSnapshot,
  FeedbackMessage,
  FeedbackReadMessageResult,
} from "../../../src/features/account/types/feedback";
import { getFeedbackDeviceSecret } from "./feedbackStore";
import { normalizeExternalUrl } from "../app/externalUrlPolicy";

export const FEEDBACK_API_BASE_URL = "https://suyan.guliacer.dpdns.org/suyan/api/feedback/v1";
export const FEEDBACK_WEB_BASE_URL = "https://suyan.guliacer.dpdns.org/suyan/feedback";
export const FEEDBACK_REQUEST_TIMEOUT_MS = 30_000;
const MAX_LOG_BYTES = 10 * 1024 * 1024;

type FeedbackCredential = { headers: Record<string, string>; key: string; assertCurrent: () => void };

let inboxInFlight: { key: string; promise: Promise<FeedbackInboxSnapshot> } | null = null;

export async function prepareFeedback(options: LogExportOptions): Promise<LogExportResult> {
  const exported = await exportLogs({ ...options, format: "zip", purpose: "feedback" });
  if (!exported.exported || !exported.filePath) return exported;

  try {
    const bytes = await fs.readFile(exported.filePath);
    if (bytes.length > MAX_LOG_BYTES) {
      throw new AppError("FEEDBACK_LOG_TOO_LARGE", "日志附件超过 10 MiB，无法附加到反馈。请缩短日志时间范围后重试。");
    }
    const draft = await createFeedbackDraft({
      appVersion: app.getVersion(),
      platform: process.platform,
      logs: {
        fileName: path.basename(exported.filePath),
        mimeType: "application/zip",
        contentBase64: bytes.toString("base64"),
      },
    });
    await shell.openExternal(normalizeExternalUrl(draft.feedbackUrl));
    return exported;
  } finally {
    await fs.rm(exported.filePath, { force: true }).catch(() => undefined);
  }
}

export async function readFeedbackInbox(force = false): Promise<FeedbackInboxSnapshot> {
  const credential = await getFeedbackCredential();
  if (inboxInFlight?.key === credential.key) return inboxInFlight.promise;
  const promise = requestJson<FeedbackInboxSnapshot>("/inbox?limit=50", {
    method: "GET",
    headers: credential.headers,
  }).then((snapshot) => {
    credential.assertCurrent();
    return normalizeInboxSnapshot(snapshot);
  }).finally(() => {
    if (inboxInFlight?.promise === promise) inboxInFlight = null;
  });
  inboxInFlight = { key: credential.key, promise };
  return promise;
}

export async function readFeedbackMessage(id: string): Promise<FeedbackReadMessageResult> {
  const normalizedId = normalizeMessageId(id);
  const credential = await getFeedbackCredential();
  const result = await requestJson<FeedbackReadMessageResult>(`/inbox/${encodeURIComponent(normalizedId)}/read`, {
    method: "POST",
    headers: credential.headers,
  });
  credential.assertCurrent();
  const normalized = {
    message: normalizeMessage(result.message),
    unreadCount: normalizeUnreadCount(result.unreadCount),
  };
  return normalized;
}

async function createFeedbackDraft(input: {
  appVersion: string;
  platform: string;
  logs: { fileName: string; mimeType: "application/zip" | "text/plain"; contentBase64: string };
}): Promise<FeedbackDraftResult> {
  const credential = await getFeedbackCredential();
  const response = await requestJson<FeedbackDraftResult>("/drafts", {
    method: "POST",
    headers: { ...credential.headers, "Content-Type": "application/json" },
    body: JSON.stringify(input),
  });
  credential.assertCurrent();
  return {
    draftId: String(response.draftId),
    feedbackUrl: normalizeFeedbackUrl(response.feedbackUrl),
    expiresAt: String(response.expiresAt),
    attachments: Array.isArray(response.attachments) ? response.attachments : [],
  };
}

async function getFeedbackCredential(): Promise<FeedbackCredential> {
  try {
    const session = await getCurrentGalleryAccessToken();
    return {
      headers: { Authorization: `Bearer ${session.accessToken}` },
      key: `account:${session.userUid}`,
      assertCurrent: () => {
        if (!session.isCurrent()) throw new AppError("FEEDBACK_ACCOUNT_CHANGED", "账户已切换，请刷新反馈收件箱后重试。");
      },
    };
  } catch (error) {
    if (!(error instanceof AccountError) || error.code !== "ACCOUNT_NOT_LOGGED_IN") throw error;
    const deviceSecret = await getFeedbackDeviceSecret();
    return { headers: { "X-Feedback-Device": deviceSecret }, key: "device", assertCurrent: () => undefined };
  }
}

async function requestJson<T>(pathName: string, init: { method: string; headers: Record<string, string>; body?: string }): Promise<T> {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), FEEDBACK_REQUEST_TIMEOUT_MS);
  try {
    const fetchImpl = typeof net?.fetch === "function" ? net.fetch.bind(net) : globalThis.fetch;
    const response = await fetchImpl(`${FEEDBACK_API_BASE_URL}${pathName}`, {
      method: init.method,
      headers: init.headers,
      body: init.body,
      signal: controller.signal,
      redirect: "error",
      credentials: "omit",
    });
    const text = await response.text();
    let payload: unknown = null;
    try { payload = text ? JSON.parse(text) : null; } catch { payload = null; }
    if (!response.ok) {
      const record = payload && typeof payload === "object" ? payload as Record<string, unknown> : {};
      const error = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : record;
      const code = typeof error.code === "string" ? error.code : response.status === 401 ? "FEEDBACK_AUTH_REQUIRED" : "FEEDBACK_NETWORK_ERROR";
      const message = typeof error.message === "string" ? error.message : `反馈服务请求失败（HTTP ${response.status}）。`;
      throw new AppError(code, message);
    }
    if (!payload || typeof payload !== "object") throw new AppError("FEEDBACK_NETWORK_ERROR", "反馈服务返回了无法解析的数据。");
    const record = payload as Record<string, unknown>;
    if (record.ok !== true) {
      const error = record.error && typeof record.error === "object" ? record.error as Record<string, unknown> : {};
      throw new AppError(typeof error.code === "string" ? error.code : "FEEDBACK_NETWORK_ERROR", typeof error.message === "string" ? error.message : "反馈服务请求失败。");
    }
    return record.data as T;
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError")) {
      throw new AppError("FEEDBACK_NETWORK_ERROR", "反馈服务请求超时，请稍后重试。");
    }
    throw new AppError("FEEDBACK_NETWORK_ERROR", "无法连接反馈服务，请检查网络与代理设置。");
  } finally {
    clearTimeout(timeoutId);
  }
}

function normalizeFeedbackUrl(value: unknown): string {
  if (typeof value !== "string" || !value.trim()) throw new AppError("FEEDBACK_RESPONSE_INVALID", "反馈服务未返回有效网页地址。");
  try {
    const url = new URL(value, FEEDBACK_WEB_BASE_URL);
    const expected = new URL(FEEDBACK_WEB_BASE_URL);
    if (url.protocol !== expected.protocol || url.host !== expected.host || url.pathname !== expected.pathname || !/^#draft=[A-Za-z0-9_-]{43}$/.test(url.hash)) throw new Error("unexpected feedback URL");
    return url.toString();
  } catch {
    throw new AppError("FEEDBACK_RESPONSE_INVALID", "反馈服务返回的网页地址无效。");
  }
}

function normalizeInboxSnapshot(value: FeedbackInboxSnapshot): FeedbackInboxSnapshot {
  return { messages: Array.isArray(value?.messages) ? value.messages.map(normalizeMessage) : [], unreadCount: normalizeUnreadCount(value?.unreadCount) };
}

function normalizeMessage(value: FeedbackMessage): FeedbackMessage {
  if (!value || typeof value !== "object") throw new AppError("FEEDBACK_RESPONSE_INVALID", "反馈服务返回的消息格式无效。");
  return { id: String(value.id), feedbackId: String(value.feedbackId), title: String(value.title), body: String(value.body), createdAt: String(value.createdAt), readAt: value.readAt === null ? null : String(value.readAt) };
}

function normalizeUnreadCount(value: unknown): number {
  return typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.floor(value)) : 0;
}

function normalizeMessageId(value: string): string {
  const id = value.trim();
  if (!id || id.length > 128 || !/^[A-Za-z0-9_-]+$/.test(id)) throw new AppError("FEEDBACK_INPUT_INVALID", "反馈消息编号无效。");
  return id;
}
