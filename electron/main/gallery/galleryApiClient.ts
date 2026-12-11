import fs from "node:fs/promises";
import path from "node:path";
import { createHash } from "node:crypto";
import { net } from "electron";
import sharp from "sharp";
import type { GallerySubmissionResult } from "../../../src/types/suyanApi";
import { getCurrentGalleryAccessToken } from "../account/accountService";
import { logger } from "../appLogger";
import {
  completeGallerySubmissionGuard,
  releaseGallerySubmissionGuard,
  reserveGallerySubmissionGuard,
} from "./gallerySubmissionGuard";
import { AppError } from "../ipc/errors";
import { findLibraryItemById } from "../library/libraryStore";
import { resolveMediaAbsolutePath } from "../library/mediaPathResolver";
import { resolveLibraryMediaPath } from "../library/mediaLookup";
import { getPromptImageGroupKey } from "../../../src/features/library/utils/promptImageGroups";
import { toPromptCardData } from "../../../src/features/library/utils/promptFilters";
import {
  GALLERY_ERROR_CODES,
  assertGallerySubmissionImageSize,
  gallerySubmissionError,
  MAX_GALLERY_SUBMISSION_REFERENCE_IMAGES,
  normalizeGallerySubmissionInput,
  parseGallerySubmissionResponse,
} from "../library/gallerySubmission";

export const GALLERY_DESKTOP_SUBMISSION_URL = "https://guliacer.ggff.net/api/v1/desktop/submissions";
const SUBMISSION_TIMEOUT_MS = 90_000;
const submittingItemIds = new Set<string>();
const mediaExtensions = new Set([".mp4", ".webm", ".mov", ".mkv", ".avi", ".mp3", ".wav", ".m4a", ".ogg", ".flac", ".aac"]);

function errorCode(error: unknown): string {
  return error && typeof error === "object" && "code" in error ? String(error.code) : "";
}

function isTimeout(error: unknown): boolean {
  return error instanceof Error && (error.name === "AbortError" || error.name === "TimeoutError");
}

type SubmissionImageErrorCodes = {
  missing: typeof GALLERY_ERROR_CODES.IMAGE_MISSING | typeof GALLERY_ERROR_CODES.REFERENCE_IMAGE_MISSING;
  invalid: typeof GALLERY_ERROR_CODES.IMAGE_INVALID | typeof GALLERY_ERROR_CODES.REFERENCE_IMAGE_INVALID;
  tooLarge: typeof GALLERY_ERROR_CODES.IMAGE_TOO_LARGE | typeof GALLERY_ERROR_CODES.REFERENCE_IMAGE_TOO_LARGE;
  unsupported: typeof GALLERY_ERROR_CODES.MEDIA_UNSUPPORTED | typeof GALLERY_ERROR_CODES.REFERENCE_MEDIA_UNSUPPORTED;
};

const effectImageErrorCodes: SubmissionImageErrorCodes = {
  missing: GALLERY_ERROR_CODES.IMAGE_MISSING,
  invalid: GALLERY_ERROR_CODES.IMAGE_INVALID,
  tooLarge: GALLERY_ERROR_CODES.IMAGE_TOO_LARGE,
  unsupported: GALLERY_ERROR_CODES.MEDIA_UNSUPPORTED,
};

const referenceImageErrorCodes: SubmissionImageErrorCodes = {
  missing: GALLERY_ERROR_CODES.REFERENCE_IMAGE_MISSING,
  invalid: GALLERY_ERROR_CODES.REFERENCE_IMAGE_INVALID,
  tooLarge: GALLERY_ERROR_CODES.REFERENCE_IMAGE_TOO_LARGE,
  unsupported: GALLERY_ERROR_CODES.REFERENCE_MEDIA_UNSUPPORTED,
};

async function readSubmissionImage(
  filePath: string,
  errorCodes: SubmissionImageErrorCodes = effectImageErrorCodes,
): Promise<{ bytes: Buffer; mimeType: string; extension: string }> {
  let bytes: Buffer;
  try {
    const stat = await fs.stat(filePath);
    if (!stat.isFile()) throw gallerySubmissionError(errorCodes.missing);
    assertGallerySubmissionImageSize(stat.size, errorCodes.tooLarge);
    bytes = await fs.readFile(filePath);
    // The source may change between stat and read; enforce the limit on actual bytes too.
    assertGallerySubmissionImageSize(bytes.length, errorCodes.tooLarge);
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw gallerySubmissionError(errorCode(error) === "ENOENT" ? errorCodes.missing : errorCodes.invalid);
  }

  try {
    const decoder = sharp(bytes, { failOn: "error", limitInputPixels: 64_000_000 });
    const metadata = await decoder.metadata();
    if (!metadata.width || !metadata.height) throw new Error("Invalid dimensions");
    const formats: Record<string, { mimeType: string; extension: string }> = {
      png: { mimeType: "image/png", extension: "png" },
      jpeg: { mimeType: "image/jpeg", extension: "jpg" },
      webp: { mimeType: "image/webp", extension: "webp" },
      gif: { mimeType: "image/gif", extension: "gif" },
    };
    const format = metadata.format === "heif" && metadata.compression === "av1"
      ? { mimeType: "image/avif", extension: "avif" }
      : formats[metadata.format ?? ""];
    if (!format) throw new Error("Unsupported image format");
    // Metadata alone can accept a truncated file. Complete decoding must succeed.
    await decoder.toBuffer();
    return { bytes, ...format };
  } catch {
    // Extension is only a hint for the error message, never evidence of a valid image.
    throw gallerySubmissionError(mediaExtensions.has(path.extname(filePath).toLowerCase())
      ? errorCodes.unsupported : errorCodes.invalid);
  }
}

export async function submitCurrentLibraryItemToGallery(value: unknown): Promise<GallerySubmissionResult> {
  const input = normalizeGallerySubmissionInput(value);
  if (submittingItemIds.has(input.itemId)) throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_IN_PROGRESS);
  submittingItemIds.add(input.itemId);
  const startedAt = Date.now();
  let reservationId: string | null = null;
  let keepReservation = false;
  try {
    let session: Awaited<ReturnType<typeof getCurrentGalleryAccessToken>>;
    try {
      session = await getCurrentGalleryAccessToken();
    } catch (error) {
      const code = errorCode(error);
      if (code === "ACCOUNT_NETWORK_ERROR") throw gallerySubmissionError(GALLERY_ERROR_CODES.NETWORK_ERROR);
      if (isTimeout(error) || code === "ACCOUNT_TIMEOUT") throw gallerySubmissionError(GALLERY_ERROR_CODES.TIMEOUT);
      throw gallerySubmissionError(GALLERY_ERROR_CODES.AUTH_REQUIRED);
    }
    const item = await findLibraryItemById(input.itemId);
    if (!item) throw gallerySubmissionError(GALLERY_ERROR_CODES.ITEM_NOT_FOUND);
    if (item.promptType === "video") throw gallerySubmissionError(GALLERY_ERROR_CODES.MEDIA_UNSUPPORTED);
    if (!item.imageFileName) throw gallerySubmissionError(GALLERY_ERROR_CODES.IMAGE_MISSING);
    let filePath: string;
    try {
      filePath = await resolveMediaAbsolutePath(item);
    } catch {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.IMAGE_MISSING);
    }
    const image = await readSubmissionImage(filePath);
    const referenceFileNames = item.videoReferenceImages ?? [];
    if (referenceFileNames.length > MAX_GALLERY_SUBMISSION_REFERENCE_IMAGES) {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.REFERENCE_TOO_MANY);
    }
    const referenceImages: Array<{ bytes: Buffer; mimeType: string; extension: string }> = [];
    for (const referenceFileName of referenceFileNames) {
      let referencePath: string;
      try {
        referencePath = await resolveLibraryMediaPath(referenceFileName);
      } catch {
        throw gallerySubmissionError(GALLERY_ERROR_CODES.REFERENCE_IMAGE_MISSING);
      }
      referenceImages.push(await readSubmissionImage(referencePath, referenceImageErrorCodes));
    }
    if (!session.isCurrent()) throw gallerySubmissionError(GALLERY_ERROR_CODES.AUTH_REQUIRED);

    const contentFingerprintHash = createHash("sha256")
      .update("effect\0")
      .update(image.bytes)
      .update("\0references\0")
      .update(String(referenceImages.length))
      .update("\0");
    for (const reference of referenceImages) {
      contentFingerprintHash
        .update(String(reference.bytes.length))
        .update(":")
        .update(reference.bytes)
        .update("\0");
    }
    const contentFingerprint = contentFingerprintHash
      .update("\0")
      .update(normalizeDuplicateText(input.title))
      .update("\0")
      .update(normalizeDuplicateText(input.prompt))
      .update("\0")
      .update(normalizeDuplicateText(input.negativePrompt))
      .digest("hex");
    const groupFingerprint = createHash("sha256")
      .update(getPromptImageGroupKey(toPromptCardData({
        ...item,
        title: input.title,
        prompt: input.prompt,
        negativePrompt: input.negativePrompt,
      })))
      .digest("hex");
    let reservation: Awaited<ReturnType<typeof reserveGallerySubmissionGuard>>;
    try {
      reservation = await reserveGallerySubmissionGuard({
        accountUid: session.userUid,
        contentFingerprint,
        groupFingerprint,
      });
      reservationId = reservation.id;
    } catch (error) {
      if (error instanceof AppError) throw error;
      logger.warn("library", "gallery:submission-guard-failed", { code: "GALLERY_SUBMISSION_GUARD_UNAVAILABLE" });
      throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_GUARD_UNAVAILABLE);
    }

    const form = new FormData();
    form.append("image", new Blob([new Uint8Array(image.bytes)], { type: image.mimeType }), "effect." + image.extension);
    referenceImages.forEach((reference, index) => {
      form.append(
        "referenceImages",
        new Blob([new Uint8Array(reference.bytes)], { type: reference.mimeType }),
        `reference-${index + 1}.${reference.extension}`,
      );
    });
    form.append("title", input.title);
    form.append("prompt", input.prompt);
    form.append("negativePrompt", input.negativePrompt);
    let response: Response;
    try {
      response = await net.fetch(GALLERY_DESKTOP_SUBMISSION_URL, {
        method: "POST",
        headers: {
          Authorization: "Bearer " + session.accessToken,
          "X-SuYan-Submission-Status": "actual",
        },
        credentials: "omit",
        redirect: "error",
        body: form,
        signal: AbortSignal.timeout(SUBMISSION_TIMEOUT_MS),
      });
    } catch (error) {
      keepReservation = !(error instanceof AppError);
      if (error instanceof AppError) throw error;
      throw gallerySubmissionError(isTimeout(error) ? GALLERY_ERROR_CODES.TIMEOUT : GALLERY_ERROR_CODES.RESPONSE_INVALID);
    }
    keepReservation = response.status >= 500 || (response.status >= 200 && response.status < 300);
    let payload: unknown;
    try { payload = await response.json(); } catch (error) {
      // A body-read failure cannot tell us whether Gallery already saved the work.
      keepReservation = true;
      throw gallerySubmissionError(isTimeout(error) ? GALLERY_ERROR_CODES.TIMEOUT : GALLERY_ERROR_CODES.RESPONSE_INVALID);
    }
    const result: GallerySubmissionResult = parseGallerySubmissionResponse(response.status, payload);
    keepReservation = false;
    try {
      await completeGallerySubmissionGuard(reservation.id);
    } catch {
      logger.warn("library", "gallery:submission-guard-complete-failed", { code: "GALLERY_SUBMISSION_GUARD_UNAVAILABLE" });
      keepReservation = true;
    }
    reservationId = null;
    logger.info("library", "gallery:submitted", {
      itemId: input.itemId, submissionId: result.submissionId, status: result.status, durationMs: Date.now() - startedAt,
    });
    return result;
  } finally {
    if (reservationId && !keepReservation) {
      await releaseGallerySubmissionGuard(reservationId).catch(() => {
        logger.warn("library", "gallery:submission-guard-release-failed", { code: "GALLERY_SUBMISSION_GUARD_UNAVAILABLE" });
      });
    }
    submittingItemIds.delete(input.itemId);
  }
}

function normalizeDuplicateText(value: string): string {
  return value.normalize("NFKC").trim().replace(/\s+/gu, " ").toLocaleLowerCase();
}
