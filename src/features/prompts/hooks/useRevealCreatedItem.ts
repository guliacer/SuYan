import { useEffect, useRef, type RefObject } from "react";
import { revealCreatedItem } from "../utils/revealCreatedItem";

/** Reveal once, after the filtered list has actually committed the new row. */
export function useRevealCreatedItem(root: RefObject<HTMLElement | null>, createdId: string | null | undefined, visibleIds: readonly string[], renderKey?: string): void {
  const revealedId = useRef<string | null>(null);
  useEffect(() => {
    if (!createdId || revealedId.current === createdId || !visibleIds.includes(createdId)) return;
    const frame = window.requestAnimationFrame(() => {
      if (revealCreatedItem(root.current, createdId)) revealedId.current = createdId;
    });
    return () => window.cancelAnimationFrame(frame);
  }, [root, createdId, visibleIds, renderKey]);
}
