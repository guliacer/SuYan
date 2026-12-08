import fs from "node:fs/promises";
import type { ExternalMediaStatus, LibraryFile, LibraryItem, LibraryRoot } from "../../../src/features/library/types/library";
import { resolveExternalMediaPath } from "../../../src/features/library/utils/externalMediaPath";
import { readLibraryRoots } from "./libraryRoots";
import { mapWithConcurrency } from "./asyncMap";
import { logger } from "../appLogger";

export type ExternalMediaHealth = {
  status: ExternalMediaStatus;
  size: number | null;
  mtimeMs: number | null;
};

type ExternalMediaInspection = {
  health: ExternalMediaHealth;
  confirmedMissing: boolean;
};

type RefreshExternalMediaOptions = {
  roots?: readonly LibraryRoot[];
  itemIds?: ReadonlySet<string>;
};

const missingHealth: ExternalMediaHealth = { status: "missing", size: null, mtimeMs: null };

/** Reads external sources without touching them and returns a normalized health snapshot. */
export async function inspectExternalMedia(
  item: Pick<LibraryItem, "mediaStorage">,
  roots?: Awaited<ReturnType<typeof readLibraryRoots>>,
): Promise<ExternalMediaHealth | null> {
  const availableRoots = roots ?? (await readLibraryRoots());
  const rootsById = new Map(availableRoots.map((root) => [root.id, root]));
  return (await inspectExternalMediaWithRootIndex(item, rootsById))?.health ?? null;
}

async function inspectExternalMediaWithRootIndex(
  item: Pick<LibraryItem, "mediaStorage">,
  rootsById: ReadonlyMap<string, LibraryRoot>,
): Promise<ExternalMediaInspection | null> {
  const storage = item.mediaStorage;
  if (!storage || storage === "managed") {
    return null;
  }

  const root = rootsById.get(storage.rootId);
  if (!root || root.status === "missing") {
    return { health: missingHealth, confirmedMissing: false };
  }

  let sourcePath: string;
  try {
    sourcePath = resolveExternalMediaPath(root.absolutePath, storage.relativePath);
  } catch {
    return { health: missingHealth, confirmedMissing: false };
  }

  try {
    const stats = await fs.stat(sourcePath);
    return stats.isFile()
      ? { health: { status: "available", size: stats.size, mtimeMs: stats.mtimeMs }, confirmedMissing: false }
      : { health: missingHealth, confirmedMissing: true };
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    // Permission / I/O errors and disconnected roots must remain recoverable.
    return { health: missingHealth, confirmedMissing: code === "ENOENT" || code === "ENOTDIR" };
  }
}

/** Prune confirmed deletions; keep unavailable mounts and preserve identity when nothing changed. */
export async function refreshExternalMediaHealth(
  library: LibraryFile,
  options?: RefreshExternalMediaOptions,
): Promise<LibraryFile> {
  const externalItems = library.items.filter((item) =>
    item.mediaStorage && item.mediaStorage !== "managed" && (!options?.itemIds || options.itemIds.has(item.id)),
  );
  if (externalItems.length === 0) {
    return library;
  }

  const roots = options?.roots ?? await readLibraryRoots();
  const rootsById = new Map(roots.map((root) => [root.id, root]));
  const healthEntries = await mapWithConcurrency(externalItems, 32, async (item) =>
    [item.id, await inspectExternalMediaWithRootIndex(item, rootsById)] as const,
  );
  const healthById = new Map(healthEntries);
  const candidateRootIds = new Set(externalItems.flatMap((item) => {
    const storage = item.mediaStorage;
    return storage && storage !== "managed" && healthById.get(item.id)?.confirmedMissing ? [storage.rootId] : [];
  }));
  // Recheck each mount after inspecting files, so losing a drive mid-check cannot empty the index.
  const readableRoots = new Set((await mapWithConcurrency([...candidateRootIds], 4, async (rootId) => {
    const root = rootsById.get(rootId);
    if (!root || root.status === "missing") return null;
    try {
      const directory = await fs.opendir(root.absolutePath);
      await directory.close();
      return rootId;
    } catch {
      return null;
    }
  })).filter((rootId): rootId is string => rootId !== null));

  let changed = false;
  let removedCount = 0;
  const items: LibraryItem[] = [];
  for (const item of library.items) {
    const inspection = healthById.get(item.id);
    const current = item.mediaStorage;
    if (!inspection || !current || current === "managed") {
      items.push(item);
      continue;
    }
    if (inspection.confirmedMissing && readableRoots.has(current.rootId)) {
      changed = true;
      removedCount += 1;
      continue;
    }

    const health = inspection.health;
    if (current.status === health.status && (current.size ?? null) === health.size && (current.mtimeMs ?? null) === health.mtimeMs) {
      items.push(item);
    } else {
      changed = true;
      items.push({ ...item, mediaStorage: { ...current, ...health } });
    }
  }
  if (removedCount > 0) {
    logger.info("library", "external-media:pruned", { removedCount, checkedCount: externalItems.length });
  }
  return changed ? { ...library, items } : library;
}
