import { app, net } from "electron";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { logger } from "../appLogger";
import { AppError } from "../ipc/errors";
import { compareSemver, normalizeVersion } from "./updateCheckerModel";
import { SUYAN_UPDATE_SIGNING_PUBLIC_KEY_PEM } from "./updateSigningPublicKey";
import { normalizeUpdateDownloads } from "../../shared/updateDownloads";
import { SUYAN_UPDATE_CHANNELS, type LatestUpdatePayload, type SuyanUpdateChannel, type UpdateManifestPayload, type UpdateBackupSources } from "./updateTypes";

const fsp = fs.promises;
type UpdateConfig = { manifestBaseUrl?: string };
type VerifiedManifest = { payload: UpdateManifestPayload; url: string };
const LATEST_FILE = "latest.json";
const BACKUP_SOURCES_FILE = "suyan-update-backup-sources.json";
const MAX_META_BYTES = 12 * 1024 * 1024;
function isRecord(value: unknown): value is Record<string, unknown> { return Boolean(value) && typeof value === "object" && !Array.isArray(value); }
function digest(data: Buffer): string { return crypto.createHash("sha256").update(data).digest("hex"); }
function readConfig(): UpdateConfig | null {
  for (const file of [path.join(process.resourcesPath, "suyan-update-config.json"), path.join(app.getAppPath(), "suyan-update-config.json")]) {
    try { const value = JSON.parse(fs.readFileSync(file, "utf8")) as unknown; if (isRecord(value)) return value as UpdateConfig; } catch { /* try next location */ }
  }
  return null;
}
function installRoot(): string { if (!app.isPackaged) throw new AppError("UPDATE_DEV_BUILD", "开发模式下不执行应用文件更新。"); return path.dirname(process.execPath); }
function normalizeBackupSources(value: unknown): UpdateBackupSources {
  const backups = isRecord(value) ? value : {}; const baidu = isRecord(backups.baidu) ? backups.baidu : {}; const quark = isRecord(backups.quark) ? backups.quark : {};
  const urlValue = (input: unknown) => { if (typeof input !== "string") return ""; try { const parsed = new URL(input); return parsed.protocol === "https:" && !parsed.username && !parsed.password ? parsed.toString() : ""; } catch { return ""; } };
  return { baidu: { url: urlValue(baidu.url), extractionCode: typeof baidu.extractionCode === "string" && /^[A-Za-z0-9]{1,12}$/.test(baidu.extractionCode) ? baidu.extractionCode : null }, quark: { url: urlValue(quark.url) } };
}
export function getAppUpdateChannel(): SuyanUpdateChannel | null { return channelFor(readConfig()); }
export function getAppUpdateBackupSources(): UpdateBackupSources {
  for (const file of [path.join(process.resourcesPath, BACKUP_SOURCES_FILE), path.join(app.getAppPath(), BACKUP_SOURCES_FILE), path.join(app.getAppPath(), "config", "update-backup-sources.json")]) {
    try { return normalizeBackupSources(JSON.parse(fs.readFileSync(file, "utf8")) as unknown); } catch { /* try next location */ }
  }
  return normalizeBackupSources(null);
}
function installKind(root: string): "installer" | "portable" {
  try { const value = fs.readFileSync(path.join(root, ".suyan-install-kind"), "utf8").trim().toLowerCase(); if (value === "installer" || value === "portable") return value; } catch { /* legacy build */ }
  return ["unins000.exe", "Uninstall 素言.exe", "Uninstall.exe"].some((name) => fs.existsSync(path.join(root, name))) ? "installer" : "portable";
}
function channelFor(_config: UpdateConfig | null): SuyanUpdateChannel | null {
  if (!app.isPackaged) return null;
  const kind = installKind(installRoot());
  return (SUYAN_UPDATE_CHANNELS as readonly string[]).includes(kind) ? kind : null;
}
function baseUrlFrom(config: UpdateConfig | null): string | null {
  if (typeof config?.manifestBaseUrl !== "string" || !config.manifestBaseUrl.trim()) return null;
  try { const url = new URL(config.manifestBaseUrl.trim()); if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) return null; return url.toString().replace(/\/$/, ""); } catch { return null; }
}
function joinUrl(base: string, relative: string): string { return base + "/" + relative.split("/").map(encodeURIComponent).join("/"); }
function verifyEnvelope<T>(raw: Buffer): T {
  let value: unknown;
  try { value = JSON.parse(raw.toString("utf8")); } catch { throw new AppError("UPDATE_MANIFEST_INVALID", "更新清单 JSON 无效。"); }
  if (!isRecord(value) || !isRecord(value.payload) || typeof value.signature !== "string") throw new AppError("UPDATE_MANIFEST_INVALID", "更新清单签名缺失。");
  const signature = Buffer.from(value.signature, "base64");
  if (!crypto.verify(null, Buffer.from(JSON.stringify(value.payload), "utf8"), SUYAN_UPDATE_SIGNING_PUBLIC_KEY_PEM, signature)) throw new AppError("UPDATE_SIGNATURE_INVALID", "更新清单签名校验失败。");
  return value.payload as T;
}
async function fetchBytes(url: string, maxBytes = MAX_META_BYTES): Promise<Buffer> {
  const parsed = new URL(url);
  if (parsed.protocol !== "https:" || parsed.username || parsed.password) throw new AppError("UPDATE_URL_INVALID", "更新地址必须使用 HTTPS。");
  const controller = new AbortController(); const timeout = setTimeout(() => controller.abort(), 45000);
  try {
    const response = await net.fetch(parsed.toString(), { method: "GET", cache: "no-store", signal: controller.signal, headers: { Accept: "application/json, application/octet-stream" } });
    if (!response.ok) throw new AppError("UPDATE_HTTP_ERROR", "更新源返回 HTTP " + response.status + "。");
    const length = Number(response.headers.get("content-length") || 0); if (length > maxBytes) throw new AppError("UPDATE_SIZE_INVALID", "更新元数据超过大小限制。");
    const data = Buffer.from(await response.arrayBuffer()); if (data.length > maxBytes) throw new AppError("UPDATE_SIZE_INVALID", "更新元数据超过大小限制。"); return data;
  } catch (error) { if (error instanceof AppError) throw error; throw new AppError("UPDATE_NETWORK_ERROR", "无法连接素言更新源。"); }
  finally { clearTimeout(timeout); }
}
function validateManifest(input: unknown, channel: SuyanUpdateChannel): UpdateManifestPayload {
  if (!isRecord(input) || input.schemaVersion !== 1 || input.product !== "suyan" || input.channel !== channel || typeof input.version !== "string") throw new AppError("UPDATE_MANIFEST_INVALID", "版本清单与当前发行通道不匹配。");
  const version = normalizeVersion(input.version);
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new AppError("UPDATE_MANIFEST_INVALID", "更新版本号无效。");
  // Older signed manifests remain readable for version detection; patch fields are ignored.
  const downloads = normalizeUpdateDownloads(input.downloads, version);
  if (input.downloads !== undefined && (downloads.length !== 2 || downloads.some((item) => !item.sha256))) throw new AppError("UPDATE_MANIFEST_INVALID", "安装包与便携版下载信息不完整。");
  const backups = normalizeBackupSources(input.backupSources);
  const fallback = getAppUpdateBackupSources();
  let githubReleaseUrl = "https://github.com/guliacer/SuYan/releases";
  try { const url = new URL(String(input.githubReleaseUrl || "")); if (url.protocol === "https:" && !url.username && !url.password) githubReleaseUrl = url.toString(); } catch { /* use public releases page */ }
  return { schemaVersion: 1, product: "suyan", channel, version,
    publishedAt: typeof input.publishedAt === "string" ? input.publishedAt : "",
    releaseNotes: typeof input.releaseNotes === "string" ? input.releaseNotes.slice(0, 80000) : "", downloads,
    backupSources: { baidu: backups.baidu.url ? backups.baidu : fallback.baidu, quark: backups.quark.url ? backups.quark : fallback.quark }, githubReleaseUrl };
}
async function readLatestManifest(): Promise<VerifiedManifest | null> {
  const config = readConfig(); const base = baseUrlFrom(config); const channel = channelFor(config); if (!base || !channel) return null;
  const latestRaw = await fetchBytes(joinUrl(base, LATEST_FILE)); const latest = verifyEnvelope<LatestUpdatePayload>(latestRaw);
  if (latest.schemaVersion !== 1 || latest.product !== "suyan" || !isRecord(latest.channels)) throw new AppError("UPDATE_LATEST_INVALID", "最新版本索引无效。");
  const ref = latest.channels[channel]; if (!ref || typeof ref.manifestUrl !== "string" || typeof ref.manifestSha256 !== "string" || !/^[a-f0-9]{64}$/i.test(ref.manifestSha256)) throw new AppError("UPDATE_CHANNEL_MISSING", "更新清单中没有当前发行通道。");
  const raw = await fetchBytes(ref.manifestUrl); if (digest(raw) !== ref.manifestSha256.toLowerCase()) throw new AppError("UPDATE_MANIFEST_HASH", "版本清单 SHA-256 校验失败。");
  const payload = validateManifest(verifyEnvelope<unknown>(raw), channel);
  if (normalizeVersion(latest.version) !== payload.version) throw new AppError("UPDATE_VERSION_MISMATCH", "最新索引与版本清单不一致。");
  return { payload, url: ref.manifestUrl };
}
export async function checkForSignedAppUpdate(): Promise<import("./updateCheckerModel").AppUpdateCheckData | null> {
  try {
    const result = await readLatestManifest(); if (!result) return null;
    const currentVersion = normalizeVersion(app.getVersion() || "0.1.0");
    const { payload } = result;
    const available = compareSemver(payload.version, currentVersion) > 0;
    return { status: available ? "update_available" : "up_to_date", currentVersion, latestVersion: payload.version,
      releaseName: null, releaseUrl: payload.githubReleaseUrl, publishedAt: payload.publishedAt || null,
      message: available ? "发现素言 v" + payload.version + "，请选择安装包下载并安装。" : "素言 v" + currentVersion + " 已是当前版本。",
      source: "r2-manifest", channel: payload.channel, downloads: payload.downloads, backupSources: payload.backupSources, releaseNotes: payload.releaseNotes };
  } catch (error) { logger.info("network", "signed-update-check:fallback", { message: error instanceof Error ? error.message : "unknown" }); return null; }
}

// Keep the readiness acknowledgement for upgrades started by older clients.
export async function markUpdatedRendererReady(): Promise<void> {
  const stage = process.env.SUYAN_UPDATE_HEALTH_STAGE;
  if (!stage || !app.isPackaged) return;
  delete process.env.SUYAN_UPDATE_HEALTH_STAGE;
  try {
    const [temp, realStage] = await Promise.all([fsp.realpath(app.getPath("temp")), fsp.realpath(stage)]);
    if (!/^suyan-update-(?:offline-)?[a-z0-9]+$/i.test(path.relative(temp, realStage))) return;
    await fsp.writeFile(path.join(realStage, "renderer.ready"), `${process.pid}:${app.getVersion()}`, { flag: "wx" });
  } catch (error) {
    logger.warn("network", "update-renderer-ready-write-failed", { code: (error as NodeJS.ErrnoException).code });
  }
}
