import { createHash, randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { getLibraryDataDir } from "../library/libraryPaths";
import { writeTextFileAtomically } from "../library/libraryJsonPersistence";
import { GALLERY_ERROR_CODES, gallerySubmissionError } from "../library/gallerySubmission";

export const GALLERY_SUBMISSION_GROUP_COOLDOWN_MS = 2 * 60 * 1000;
export const GALLERY_SUBMISSION_RESERVATION_TTL_MS = 15 * 60 * 1000;

type GallerySubmissionGuardInput = {
  accountUid: string;
  contentFingerprint: string;
  groupFingerprint: string;
};

type PendingReservation = {
  id: string;
  accountScope: string;
  contentFingerprint: string;
  groupFingerprint: string;
  createdAt: number;
};

type RecentGroupSubmission = {
  accountScope: string;
  groupFingerprint: string;
  submittedAt: number;
};

type GuardState = {
  schemaVersion: 1;
  submittedContent: Array<{ accountScope: string; contentFingerprint: string }>;
  recentGroups: RecentGroupSubmission[];
  pending: PendingReservation[];
};

type GuardStoreOptions = {
  now?: () => number;
  cooldownMs?: number;
  reservationTtlMs?: number;
};

const stateFileName = "gallery-submission-guard.json";
const emptyState = (): GuardState => ({ schemaVersion: 1, submittedContent: [], recentGroups: [], pending: [] });

export function createGallerySubmissionGuardStore(filePath: string, options: GuardStoreOptions = {}) {
  const now = options.now ?? Date.now;
  const cooldownMs = options.cooldownMs ?? GALLERY_SUBMISSION_GROUP_COOLDOWN_MS;
  const reservationTtlMs = options.reservationTtlMs ?? GALLERY_SUBMISSION_RESERVATION_TTL_MS;
  let queue: Promise<void> = Promise.resolve();

  function enqueue<T>(operation: () => Promise<T>): Promise<T> {
    const result = queue.then(operation, operation);
    queue = result.then(() => undefined, () => undefined);
    return result;
  }

  async function readState(): Promise<GuardState> {
    let text: string;
    try {
      text = await fs.readFile(filePath, "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return emptyState();
      throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_GUARD_UNAVAILABLE);
    }

    try {
      const parsed: unknown = JSON.parse(text);
      if (!isGuardState(parsed)) throw new Error("Invalid guard state");
      return parsed;
    } catch {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_GUARD_UNAVAILABLE);
    }
  }

  async function writeState(state: GuardState): Promise<void> {
    try {
      await writeTextFileAtomically(filePath, `${JSON.stringify(state, null, 2)}\n`);
    } catch {
      throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_GUARD_UNAVAILABLE);
    }
  }

  function prune(state: GuardState, timestamp: number): GuardState {
    return {
      ...state,
      recentGroups: state.recentGroups.filter((entry) => timestamp - entry.submittedAt < cooldownMs),
      pending: state.pending.filter((entry) => timestamp - entry.createdAt < reservationTtlMs),
    };
  }

  return {
    reserve(input: GallerySubmissionGuardInput): Promise<{ id: string }> {
      return enqueue(async () => {
        const timestamp = now();
        const state = prune(await readState(), timestamp);
        const accountScope = hash(input.accountUid);
        const contentFingerprint = hash(input.contentFingerprint);
        const groupFingerprint = hash(input.groupFingerprint);

        if (state.pending.some((entry) => entry.accountScope === accountScope && entry.contentFingerprint === contentFingerprint)) {
          throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_PENDING);
        }
        if (state.submittedContent.some((entry) => entry.accountScope === accountScope && entry.contentFingerprint === contentFingerprint)) {
          throw gallerySubmissionError(GALLERY_ERROR_CODES.DUPLICATE_SUBMISSION);
        }
        if (state.recentGroups.some((entry) => entry.accountScope === accountScope && entry.groupFingerprint === groupFingerprint)) {
          throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_COOLDOWN);
        }
        if (state.pending.some((entry) => entry.accountScope === accountScope && entry.groupFingerprint === groupFingerprint)) {
          throw gallerySubmissionError(GALLERY_ERROR_CODES.SUBMISSION_PENDING);
        }

        const id = randomUUID();
        state.pending.push({ id, accountScope, contentFingerprint, groupFingerprint, createdAt: timestamp });
        await writeState(state);
        return { id };
      });
    },

    complete(id: string): Promise<void> {
      return enqueue(async () => {
        const timestamp = now();
        const state = prune(await readState(), timestamp);
        const index = state.pending.findIndex((entry) => entry.id === id);
        if (index < 0) return;
        const [reservation] = state.pending.splice(index, 1);
        if (!state.submittedContent.some((entry) => entry.accountScope === reservation.accountScope
          && entry.contentFingerprint === reservation.contentFingerprint)) {
          state.submittedContent.push({ accountScope: reservation.accountScope, contentFingerprint: reservation.contentFingerprint });
        }
        state.recentGroups = state.recentGroups.filter((entry) => !(entry.accountScope === reservation.accountScope
          && entry.groupFingerprint === reservation.groupFingerprint));
        state.recentGroups.push({
          accountScope: reservation.accountScope,
          groupFingerprint: reservation.groupFingerprint,
          submittedAt: timestamp,
        });
        await writeState(state);
      });
    },

    release(id: string): Promise<void> {
      return enqueue(async () => {
        const state = prune(await readState(), now());
        const next = state.pending.filter((entry) => entry.id !== id);
        if (next.length === state.pending.length) return;
        state.pending = next;
        await writeState(state);
      });
    },
  };
}

let defaultStore: ReturnType<typeof createGallerySubmissionGuardStore> | null = null;

function getDefaultStore() {
  if (!defaultStore) {
    defaultStore = createGallerySubmissionGuardStore(path.join(getLibraryDataDir(), stateFileName));
  }
  return defaultStore;
}

export function reserveGallerySubmissionGuard(input: GallerySubmissionGuardInput): Promise<{ id: string }> {
  return getDefaultStore().reserve(input);
}

export function completeGallerySubmissionGuard(id: string): Promise<void> {
  return getDefaultStore().complete(id);
}

export function releaseGallerySubmissionGuard(id: string): Promise<void> {
  return getDefaultStore().release(id);
}

function hash(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

function isGuardState(value: unknown): value is GuardState {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return record.schemaVersion === 1
    && Array.isArray(record.submittedContent)
    && record.submittedContent.every((entry) => isRecord(entry)
      && typeof entry.accountScope === "string"
      && typeof entry.contentFingerprint === "string")
    && Array.isArray(record.recentGroups)
    && record.recentGroups.every((entry) => isRecord(entry)
      && typeof entry.accountScope === "string"
      && typeof entry.groupFingerprint === "string"
      && typeof entry.submittedAt === "number" && Number.isFinite(entry.submittedAt))
    && Array.isArray(record.pending)
    && record.pending.every((entry) => isRecord(entry)
      && typeof entry.id === "string"
      && typeof entry.accountScope === "string"
      && typeof entry.contentFingerprint === "string"
      && typeof entry.groupFingerprint === "string"
      && typeof entry.createdAt === "number" && Number.isFinite(entry.createdAt));
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}
