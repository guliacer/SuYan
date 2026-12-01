import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { BrowserWindow, Notification } from "electron";
import { logger } from "../appLogger";
import { AppError } from "../ipc/errors";
import { importLibraryArchiveFiles } from "./archiveStore";
import { readLibraryRoots } from "./libraryRoots";
import { ipcChannels } from "../../shared/ipcChannels";
import { getAllowedGalleryHosts, parseGalleryImportDeeplink } from "./galleryImportDeeplinkUrl";

/**
 * Gallery 深链导入：suyan://import?url=<https 下载地址>
 *
 * - 只接受 https 且命中白名单域名的下载地址，避免被任意网页当作下载器。
 * - 下载到系统临时目录，大小上限 64 MiB，导入后立即删除。
 * - 复用 archiveStore 的分享包校验与落盘链路，不另写解析器。
 */
export {
  findGalleryImportDeeplink,
  GALLERY_IMPORT_DEEPLINK_HOST,
  isGalleryImportDeeplink,
  parseGalleryImportDeeplink,
} from "./galleryImportDeeplinkUrl";

const MODULE = "gallery-import-deeplink";
const MAX_ARCHIVE_BYTES = 64 * 1024 * 1024;

export type GalleryImportResult =
  | { status: "succeeded"; importedCount: number }
  | { status: "failed"; message: string };

async function downloadArchiveToTemp(downloadUrl: string): Promise<string> {
  const response = await fetch(downloadUrl, { redirect: "follow" });

  if (!response.ok) {
    throw new AppError("IMPORT_DOWNLOAD_FAILED", `下载分享包失败（HTTP ${response.status}）。`);
  }

  // 重定向后的最终地址仍必须命中白名单，防止被跳到任意站点。
  const finalUrl = new URL(response.url);
  if (finalUrl.protocol !== "https:" || !getAllowedGalleryHosts().has(finalUrl.hostname.toLowerCase())) {
    throw new AppError("IMPORT_DOWNLOAD_FAILED", "分享包下载地址不在允许的域名内。");
  }

  const declaredLength = Number(response.headers.get("content-length") ?? "");
  if (Number.isFinite(declaredLength) && declaredLength > MAX_ARCHIVE_BYTES) {
    throw new AppError("IMPORT_ARCHIVE_TOO_LARGE", "分享包超过 64 MB，已拒绝导入。");
  }

  const tempPath = path.join(os.tmpdir(), `suyan-gallery-import-${randomUUID()}.zip`);
  const chunks: Buffer[] = [];
  let receivedBytes = 0;

  try {
    if (!response.body) {
      const buffer = Buffer.from(await response.arrayBuffer());
      receivedBytes = buffer.byteLength;
      chunks.push(buffer);
    } else {
      const reader = response.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value) continue;
        receivedBytes += value.byteLength;
        if (receivedBytes > MAX_ARCHIVE_BYTES) {
          await reader.cancel().catch(() => undefined);
          throw new AppError("IMPORT_ARCHIVE_TOO_LARGE", "分享包超过 64 MB，已拒绝导入。");
        }
        chunks.push(Buffer.from(value));
      }
    }

    await fs.writeFile(tempPath, Buffer.concat(chunks));
    return tempPath;
  } catch (error) {
    await fs.rm(tempPath, { force: true }).catch(() => undefined);
    throw error;
  }
}

function broadcastImportedLibrary(library: unknown, roots: unknown, importedCount: number): void {
  const payload = {
    library,
    roots,
    rootId: null,
    source: "gallery",
    importedCount,
    missingCount: 0,
    renamedCount: 0,
  };
  BrowserWindow.getAllWindows().forEach((window) => {
    if (!window.isDestroyed()) {
      window.webContents.send(ipcChannels.libraryExternalChanged, payload);
    }
  });
}

function notifyImportResult(result: GalleryImportResult): void {
  try {
    if (!Notification.isSupported()) return;
    const notification =
      result.status === "succeeded"
        ? new Notification({
            title: "素言 · 分享包导入完成",
            body: `已导入 ${result.importedCount} 个素材。`,
          })
        : new Notification({ title: "素言 · 分享包导入失败", body: result.message });
    notification.show();
  } catch (error) {
    logger.warn(MODULE, "notify-failed", { message: String(error) });
  }
}

export async function runGalleryImport(rawUrl: string): Promise<GalleryImportResult> {
  const parsed = parseGalleryImportDeeplink(rawUrl);
  if (!parsed) {
    const result: GalleryImportResult = { status: "failed", message: "导入链接不合法。" };
    logger.warn(MODULE, "deeplink-rejected");
    notifyImportResult(result);
    return result;
  }

  let tempPath: string | null = null;
  try {
    tempPath = await downloadArchiveToTemp(parsed.downloadUrl);
    const imported = await importLibraryArchiveFiles([tempPath]);
    broadcastImportedLibrary(imported.library, await readLibraryRoots(), imported.importedCount);
    const result: GalleryImportResult = { status: "succeeded", importedCount: imported.importedCount };
    logger.info(MODULE, "import-succeeded", { importedCount: imported.importedCount });
    notifyImportResult(result);
    return result;
  } catch (error) {
    const message = error instanceof AppError ? error.message : "分享包导入失败，请稍后重试。";
    logger.error(MODULE, "import-failed", { message: String(error) });
    const result: GalleryImportResult = { status: "failed", message };
    notifyImportResult(result);
    return result;
  } finally {
    if (tempPath) {
      await fs.rm(tempPath, { force: true }).catch(() => undefined);
    }
  }
}
