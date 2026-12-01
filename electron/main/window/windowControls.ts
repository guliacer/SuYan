import { ipcMain, type BrowserWindow, type IpcMainInvokeEvent } from "electron";
import { ipcChannels } from "../../shared/ipcChannels";

type WindowControlResult =
  | { ok: true; data: Record<string, boolean> }
  | { ok: false; error: { code: string; message: string } };

const rejectedResult: WindowControlResult = {
  ok: false,
  error: { code: "WINDOW_CONTROL_REJECTED", message: "窗口操作来源无效。" },
};

let activeMainWindow: BrowserWindow | null = null;
let handlersRegistered = false;

function getActiveWindow(event: IpcMainInvokeEvent): BrowserWindow | null {
  const window = activeMainWindow;
  if (
    !window ||
    window.isDestroyed() ||
    event.sender !== window.webContents ||
    event.senderFrame !== window.webContents.mainFrame
  ) {
    return null;
  }
  return window;
}

function registerHandlersOnce(): void {
  if (handlersRegistered) return;

  ipcMain.handle(ipcChannels.windowMinimize, (event): WindowControlResult => {
    const window = getActiveWindow(event);
    if (!window) return rejectedResult;
    window.minimize();
    return { ok: true, data: { minimized: true } };
  });

  ipcMain.handle(ipcChannels.windowMaximizeToggle, (event): WindowControlResult => {
    const window = getActiveWindow(event);
    if (!window) return rejectedResult;
    if (window.isMaximized()) {
      window.unmaximize();
      return { ok: true, data: { maximized: false } };
    }
    window.maximize();
    return { ok: true, data: { maximized: true } };
  });

  ipcMain.handle(ipcChannels.windowClose, (event): WindowControlResult => {
    const window = getActiveWindow(event);
    if (!window) return rejectedResult;
    window.close();
    return { ok: true, data: { closed: true } };
  });

  ipcMain.handle(ipcChannels.windowIsMaximized, (event): WindowControlResult => {
    const window = getActiveWindow(event);
    if (!window) return rejectedResult;
    return { ok: true, data: { maximized: window.isMaximized() } };
  });

  ipcMain.handle(ipcChannels.windowAlwaysOnTopToggle, (event): WindowControlResult => {
    const window = getActiveWindow(event);
    if (!window) return rejectedResult;
    const alwaysOnTop = !window.isAlwaysOnTop();
    window.setAlwaysOnTop(alwaysOnTop);
    return { ok: true, data: { alwaysOnTop } };
  });

  ipcMain.handle(ipcChannels.windowIsAlwaysOnTop, (event): WindowControlResult => {
    const window = getActiveWindow(event);
    if (!window) return rejectedResult;
    return { ok: true, data: { alwaysOnTop: window.isAlwaysOnTop() } };
  });

  handlersRegistered = true;
}

/** Keep process-scoped IPC handlers while routing requests to the current main window. */
export function registerWindowControls(window: BrowserWindow): void {
  activeMainWindow = window;

  registerHandlersOnce();

  window.on("maximize", () => {
    if (!window.isDestroyed()) {
      window.webContents.send(ipcChannels.windowMaximizeChange, true);
    }
  });

  window.on("unmaximize", () => {
    if (!window.isDestroyed()) {
      window.webContents.send(ipcChannels.windowMaximizeChange, false);
    }
  });

  window.once("closed", () => {
    if (activeMainWindow === window) {
      activeMainWindow = null;
    }
  });
}
