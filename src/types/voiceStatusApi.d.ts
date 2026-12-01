import type { VoiceInputStatus } from "./voiceInput";

declare global {
  interface Window {
    voiceStatusApi: {
      onStatus: (callback: (status: VoiceInputStatus) => void) => () => void;
    };
  }
}

export {};
