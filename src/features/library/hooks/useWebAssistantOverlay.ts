import { useLayoutEffect, useState } from "react";
import type { WebAssistantTargetId } from "../types/webAssistant";

/** Hide native content immediately; snapshots are only an optional DOM backdrop. */
export function useWebAssistantOverlay(
  isOverlayOpen: boolean,
  platform: WebAssistantTargetId,
  customUrl?: string | null,
): string | null {
  const [snapshot, setSnapshot] = useState<string | null>(null);

  useLayoutEffect(() => {
    let cancelled = false;
    // Do not wait for capturePage: a slow/failed capture must never leave the
    // native page above the guide. Main-process capture uses stayHidden.
    void window.suyanApi.setWebAssistantVisibility(!isOverlayOpen, "content");
    if (!isOverlayOpen) {
      setSnapshot(null);
    } else {
      void window.suyanApi.captureWebAssistant(platform, customUrl)
        .then((result) => {
          if (!cancelled && result.ok) setSnapshot(result.data.dataUrl);
        })
        .catch(() => undefined);
    }
    return () => { cancelled = true; };
  }, [customUrl, isOverlayOpen, platform]);

  useLayoutEffect(() => () => {
    void window.suyanApi.setWebAssistantVisibility(true, "content");
  }, []);
  return snapshot;
}
