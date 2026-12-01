/**
 * Persisted dimensions for the prompt library UI.
 *
 * The detail editor intentionally has no maximum here: the available panel
 * height is the natural upper bound while the user is dragging.
 */
export const minPromptDetailEditorHeight = 80;

/**
 * A null height is intentional: the editor then uses the whole prompt card
 * body through flex layout instead of being assigned a fixed pixel height.
 */
export function normalizePromptDetailEditorHeight(input: unknown): number | null {
  if (input === null || input === undefined) {
    return null;
  }
  if (typeof input !== "number" || !Number.isFinite(input)) {
    return null;
  }

  return Math.max(minPromptDetailEditorHeight, Math.round(input));
}

export function normalizePromptDetailEditorSettings(input: unknown): {
  promptDetailEditorHeight: number | null;
  promptDetailEditorHeightCustomized: boolean;
} {
  const source = typeof input === "object" && input !== null
    ? input as Record<string, unknown>
    : {};
  const height = source.promptDetailEditorHeightCustomized === true
    ? normalizePromptDetailEditorHeight(source.promptDetailEditorHeight)
    : null;

  return {
    promptDetailEditorHeight: height,
    promptDetailEditorHeightCustomized: height !== null,
  };
}
