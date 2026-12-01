import {
  normalizeVoiceInputShortcut,
  voiceInputShortcutToAccelerator,
} from "../../shared/voiceInputShortcut";

export type GlobalShortcutApi = {
  register: (accelerator: string, callback: () => void) => boolean;
  unregister: (accelerator: string) => void;
};

export type GlobalShortcutResult = {
  ok: boolean;
  shortcut: string;
};

export function createVoiceInputShortcutRuntime(
  api: GlobalShortcutApi,
  onToggle: () => void,
) {
  let registeredAccelerator: string | null = null;
  let configuredShortcut = "";
  let captureActive = false;
  let desiredShortcut = "";

  function applyShortcut(value: string): GlobalShortcutResult {
    const normalized = normalizeVoiceInputShortcut(value);
    const accelerator = normalized ? voiceInputShortcutToAccelerator(normalized) : null;
    if (!normalized || !accelerator) {
      return { ok: false, shortcut: configuredShortcut };
    }

    if (accelerator === registeredAccelerator) {
      configuredShortcut = normalized;
      desiredShortcut = normalized;
      return { ok: true, shortcut: normalized };
    }

    if (!api.register(accelerator, onToggle)) {
      return { ok: false, shortcut: configuredShortcut };
    }

    const previous = registeredAccelerator;
    registeredAccelerator = accelerator;
    configuredShortcut = normalized;
    desiredShortcut = normalized;
    if (previous) api.unregister(previous);
    return { ok: true, shortcut: normalized };
  }

  return {
    setShortcut: applyShortcut,
    setCaptureActive: (active: boolean) => {
      if (captureActive === active) return;
      captureActive = active;
      if (active && registeredAccelerator) {
        api.unregister(registeredAccelerator);
        registeredAccelerator = null;
      } else if (!active && desiredShortcut) {
        const normalized = normalizeVoiceInputShortcut(desiredShortcut);
        const accelerator = normalized ? voiceInputShortcutToAccelerator(normalized) : null;
        if (normalized && accelerator && api.register(accelerator, onToggle)) {
          registeredAccelerator = accelerator;
          configuredShortcut = normalized;
        }
      }
    },
    shutdown: () => {
      if (registeredAccelerator) api.unregister(registeredAccelerator);
      registeredAccelerator = null;
      captureActive = false;
    },
    getShortcut: () => configuredShortcut,
  };
}
