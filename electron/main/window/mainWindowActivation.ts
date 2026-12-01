/** Native GUI activation is deliberately limited to the actual main window. */
export type ActivatableMainWindow = {
  isDestroyed(): boolean;
  isMinimized(): boolean;
  restore(): void;
  show(): void;
  focus(): void;
};

export function restoreAndFocusMainWindow(window: ActivatableMainWindow): void {
  if (window.isDestroyed()) return;
  if (window.isMinimized()) window.restore();
  // Reissue show even if Chromium's visibility flag is stale after a hidden
  // launcher or minimize/restore cycle. Never select an auxiliary status window.
  window.show();
  window.focus();
}

export function createMainWindowActivator<T extends ActivatableMainWindow>(options: {
  getMainWindow(): T | null;
  canCreate(): boolean;
  createWindow(): Promise<void>;
  focusWindow?: (window: T) => void;
}): () => Promise<void> {
  let creation: Promise<void> | null = null;
  const focus = options.focusWindow ?? restoreAndFocusMainWindow;
  return async () => {
    const current = options.getMainWindow();
    if (current && !current.isDestroyed()) { focus(current); return; }
    if (!options.canCreate()) return;
    if (!creation) {
      creation = Promise.resolve().then(() => options.createWindow()).then(() => {
        const mainWindow = options.getMainWindow();
        if (mainWindow && !mainWindow.isDestroyed()) focus(mainWindow);
      }).finally(() => { creation = null; });
    }
    await creation;
  };
}
