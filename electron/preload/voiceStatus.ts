import { contextBridge, ipcRenderer } from "electron";
import type { VoiceInputStatus } from "../../src/types/voiceInput";
import { IpcChannelName } from "../shared/ipcChannels";

contextBridge.exposeInMainWorld("voiceStatusApi", {
  onStatus: (callback: (status: VoiceInputStatus) => void) => {
    const handler = (_event: unknown, status: unknown) => callback(status as VoiceInputStatus);
    ipcRenderer.on(IpcChannelName.VoiceInputStatus, handler);
    return () => ipcRenderer.removeListener(IpcChannelName.VoiceInputStatus, handler);
  },
});
