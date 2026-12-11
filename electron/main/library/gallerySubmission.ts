import type { GallerySubmissionInput, GallerySubmissionResult } from "../../../src/types/suyanApi";
import { getGallerySubmissionErrorMessage } from "../../../src/features/library/utils/gallerySubmissionFeedback";
import { AppError } from "../ipc/errors";

export const GALLERY_ERROR_CODES = {
  INPUT_INVALID: "GALLERY_INPUT_INVALID",
  TITLE_REQUIRED: "GALLERY_TITLE_REQUIRED",
  AUTH_REQUIRED: "GALLERY_AUTH_REQUIRED",
  CONTRIBUTOR_REQUIRED: "GALLERY_CONTRIBUTOR_REQUIRED",
  ITEM_NOT_FOUND: "GALLERY_ITEM_NOT_FOUND",
  IMAGE_MISSING: "GALLERY_IMAGE_MISSING",
  IMAGE_INVALID: "GALLERY_IMAGE_INVALID",
  IMAGE_TOO_LARGE: "GALLERY_IMAGE_TOO_LARGE",
  REFERENCE_IMAGE_MISSING: "GALLERY_REFERENCE_IMAGE_MISSING",
  REFERENCE_IMAGE_INVALID: "GALLERY_REFERENCE_IMAGE_INVALID",
  REFERENCE_IMAGE_TOO_LARGE: "GALLERY_REFERENCE_IMAGE_TOO_LARGE",
  REFERENCE_MEDIA_UNSUPPORTED: "GALLERY_REFERENCE_MEDIA_UNSUPPORTED",
  REFERENCE_TOO_MANY: "GALLERY_REFERENCE_TOO_MANY",
  DUPLICATE_SUBMISSION: "GALLERY_DUPLICATE_SUBMISSION",
  SUBMISSION_COOLDOWN: "GALLERY_SUBMISSION_COOLDOWN",
  SUBMISSION_PENDING: "GALLERY_SUBMISSION_PENDING",
  SUBMISSION_GUARD_UNAVAILABLE: "GALLERY_SUBMISSION_GUARD_UNAVAILABLE",
  MEDIA_UNSUPPORTED: "GALLERY_MEDIA_UNSUPPORTED",
  NETWORK_ERROR: "GALLERY_NETWORK_ERROR",
  TIMEOUT: "GALLERY_TIMEOUT",
  API_UNAVAILABLE: "GALLERY_API_UNAVAILABLE",
  RESPONSE_INVALID: "GALLERY_RESPONSE_INVALID",
  SUBMISSION_FAILED: "GALLERY_SUBMISSION_FAILED",
  SUBMISSION_IN_PROGRESS: "GALLERY_SUBMISSION_IN_PROGRESS",
} as const;

type GalleryErrorCode = (typeof GALLERY_ERROR_CODES)[keyof typeof GALLERY_ERROR_CODES];

export const MAX_GALLERY_SUBMISSION_IMAGE_BYTES = 5 * 1024 * 1024;
export const MAX_GALLERY_SUBMISSION_REFERENCE_IMAGES = 12;

export function gallerySubmissionError(code: GalleryErrorCode): AppError {
  return new AppError(code, getGallerySubmissionErrorMessage(code));
}

export function assertGallerySubmissionImageSize(
  byteLength: number,
  errorCode: GalleryErrorCode = GALLERY_ERROR_CODES.IMAGE_TOO_LARGE,
): void {
  if (byteLength > MAX_GALLERY_SUBMISSION_IMAGE_BYTES) {
    throw gallerySubmissionError(errorCode);
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function normalizeGallerySubmissionInput(value: unknown): GallerySubmissionInput {
  if (!isRecord(value)) throw gallerySubmissionError(GALLERY_ERROR_CODES.INPUT_INVALID);
  const limits = { itemId: 128, title: 120, prompt: 30000, negativePrompt: 15000 } as const;
  const result = {} as GallerySubmissionInput;
  for (const field of Object.keys(limits) as (keyof GallerySubmissionInput)[]) {
    const raw = value[field];
    if (typeof raw !== "string") throw gallerySubmissionError(GALLERY_ERROR_CODES.INPUT_INVALID);
    const text = field === "itemId" || field === "title" ? raw.trim() : raw;
    if (field === "title" && !text) throw gallerySubmissionError(GALLERY_ERROR_CODES.TITLE_REQUIRED);
    if (text.length > limits[field] || ((field === "itemId" || field === "title") && !text)) {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.INPUT_INVALID);
    }
    result[field] = text;
  }
  return result;
}

export function parseGallerySubmissionResponse(status: number, value: unknown): GallerySubmissionResult {
  if (status >= 500 && status !== 501) throw gallerySubmissionError(GALLERY_ERROR_CODES.RESPONSE_INVALID);
  if (status < 200 || status >= 300 || (isRecord(value) && value.ok === false)) {
    const code = isRecord(value) && isRecord(value.error) ? value.error.code : undefined;
    if (status === 401 || code === "AUTH_REQUIRED" || code === "IDENTITY_TOKEN_INVALID") {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.AUTH_REQUIRED);
    }
    if (code === "CONTRIBUTOR_REQUIRED" || code === "PERMISSION_REQUIRED") {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.CONTRIBUTOR_REQUIRED);
    }
    if (status === 409 || code === "DUPLICATE_SUBMISSION") throw gallerySubmissionError(GALLERY_ERROR_CODES.DUPLICATE_SUBMISSION);
    if (code === "SUBMISSION_COOLDOWN") throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_COOLDOWN);
    if (code === "SUBMISSION_PENDING") throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_PENDING);
    if (code === "REFERENCE_IMAGE_TOO_LARGE") throw gallerySubmissionError(GALLERY_ERROR_CODES.REFERENCE_IMAGE_TOO_LARGE);
    if (code === "REFERENCE_IMAGES_TOO_MANY") throw gallerySubmissionError(GALLERY_ERROR_CODES.REFERENCE_TOO_MANY);
    if (status === 413 || code === "UPLOAD_TOO_LARGE") throw gallerySubmissionError(GALLERY_ERROR_CODES.IMAGE_TOO_LARGE);
    if (status === 415 || code === "INVALID_UPLOAD" || code === "IMAGE_CONTENT_INVALID" || code === "IMAGE_TYPE_UNSUPPORTED") {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.IMAGE_INVALID);
    }
    if (status === 404 || status === 405 || status === 501) throw gallerySubmissionError(GALLERY_ERROR_CODES.API_UNAVAILABLE);
    throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_FAILED);
  }
  if (!isRecord(value) || value.ok !== true || value.error !== undefined || !isRecord(value.data)) {
    throw gallerySubmissionError(GALLERY_ERROR_CODES.RESPONSE_INVALID);
  }
  const { submissionId, status: submissionStatus, workStatus } = value.data;
  if (typeof submissionId !== "string" || !submissionId.trim() || submissionId.length > 128) {
    throw gallerySubmissionError(GALLERY_ERROR_CODES.RESPONSE_INVALID);
  }
  if (submissionStatus === "published") {
    if (workStatus !== undefined) throw gallerySubmissionError(GALLERY_ERROR_CODES.RESPONSE_INVALID);
    return { submissionId, status: "published" };
  }
  if (submissionStatus !== "pending" || (workStatus !== undefined && workStatus !== "published")) {
    throw gallerySubmissionError(GALLERY_ERROR_CODES.RESPONSE_INVALID);
  }
  return { submissionId, status: workStatus === "published" ? "published" : "pending" };
}
