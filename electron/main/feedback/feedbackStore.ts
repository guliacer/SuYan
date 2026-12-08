import { app, safeStorage } from "electron";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { AppError } from "../ipc/errors";
import { getLibraryDataDir } from "../library/libraryPaths";

const FEEDBACK_DEVICE_SCHEMA_VERSION = 1 as const;
const FEEDBACK_DEVICE_FILE = "feedback-device.json";
const SAFE_PREFIX = "safe1:";

let cachedSecret: string | null = null;

export async function getFeedbackDeviceSecret(): Promise<string> {
  if (cachedSecret) return cachedSecret;
  const filePath = path.join(getLibraryDataDir(), FEEDBACK_DEVICE_FILE);
  try {
    const content = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(content) as { schemaVersion?: unknown; secret?: unknown };
    if (parsed.schemaVersion === FEEDBACK_DEVICE_SCHEMA_VERSION && typeof parsed.secret === "string") {
      const secret = decodeStoredSecret(parsed.secret);
      if (isValidSecret(secret)) {
        cachedSecret = secret;
        return secret;
      }
    }
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") {
      throw new AppError("FEEDBACK_DEVICE_STORAGE_ERROR", "反馈设备标识读取失败。");
    }
  }

  const secret = crypto.randomBytes(32).toString("base64url");
  const storedSecret = encodeStoredSecret(secret);
  await fs.mkdir(getLibraryDataDir(), { recursive: true });
  const tempPath = `${filePath}.tmp`;
  try {
    await fs.writeFile(
      tempPath,
      JSON.stringify({ schemaVersion: FEEDBACK_DEVICE_SCHEMA_VERSION, secret: storedSecret }, null, 2),
      "utf8",
    );
    await fs.rename(tempPath, filePath);
  } catch {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw new AppError("FEEDBACK_DEVICE_STORAGE_ERROR", "反馈设备标识保存失败，请检查数据目录是否可写。");
  }
  cachedSecret = secret;
  return secret;
}

export function resetFeedbackDeviceSecretForTests(): void {
  cachedSecret = null;
}

function encodeStoredSecret(secret: string): string {
  if (safeStorage.isEncryptionAvailable()) {
    try {
      return `${SAFE_PREFIX}${safeStorage.encryptString(secret).toString("base64")}`;
    } catch {
      // Development fallback below.
    }
  }
  if (app.isPackaged) {
    throw new AppError("FEEDBACK_DEVICE_STORAGE_UNAVAILABLE", "系统加密不可用，无法保存匿名反馈标识。");
  }
  return `dev1:${Buffer.from(secret, "utf8").toString("base64")}`;
}

function decodeStoredSecret(value: string): string | null {
  try {
    if (value.startsWith(SAFE_PREFIX)) {
      return safeStorage.decryptString(Buffer.from(value.slice(SAFE_PREFIX.length), "base64"));
    }
    if (value.startsWith("dev1:")) {
      return Buffer.from(value.slice("dev1:".length), "base64").toString("utf8");
    }
  } catch {
    return null;
  }
  return null;
}

function isValidSecret(value: string | null): value is string {
  return Boolean(value && /^[A-Za-z0-9_-]{43,128}$/.test(value));
}
