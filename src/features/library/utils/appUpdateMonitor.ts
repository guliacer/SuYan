import type { AppUpdateCheckData, SuyanApi } from "@/types/suyanApi";

export const AUTOMATIC_UPDATE_INTERVAL_MS = 30 * 60 * 1000;
export const UPDATE_FOCUS_THROTTLE_MS = 5 * 60 * 1000;
type UpdateApi = Pick<SuyanApi, "readAppUpdatePreferences" | "checkForUpdates">;
type UpdateEventTarget = Pick<EventTarget, "addEventListener" | "removeEventListener">;
type MonitorOptions = { api: UpdateApi; onAvailable: (update: AppUpdateCheckData) => void; eventTarget?: UpdateEventTarget };
const canonicalVersion = (value: string | null) => value?.trim().replace(/^v/i, "") ?? null;

/** Starts only after the startup overlay is gone. Returning cleanup also cancels pending callbacks. */
export function startAutomaticUpdateChecks({ api, onAvailable, eventTarget = window }: MonitorOptions): () => void {
  let stopped = false;
  let checking = false;
  let lastCheckAt = Number.NEGATIVE_INFINITY;
  const notifiedVersions = new Set<string>();
  async function check(reason: "startup" | "interval" | "focus" | "online") {
    if (stopped || checking || (reason === "focus" && Date.now() - lastCheckAt < UPDATE_FOCUS_THROTTLE_MS)) return;
    checking = true;
    lastCheckAt = Date.now();
    try {
      let ignoredVersion: string | null = null;
      try {
        const preferences = await api.readAppUpdatePreferences();
        if (preferences.ok) ignoredVersion = canonicalVersion(preferences.data.ignoredVersion);
      } catch { /* Missing or damaged settings must not become a permanent update opt-out. */ }
      if (stopped) return;
      const result = await api.checkForUpdates();
      if (stopped || !result.ok || result.data.status !== "update_available") return;
      const latestVersion = canonicalVersion(result.data.latestVersion);
      if (!latestVersion || !/^\d+\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/.test(latestVersion) || latestVersion === ignoredVersion || notifiedVersions.has(latestVersion)) return;
      notifiedVersions.add(latestVersion);
      onAvailable({ ...result.data, latestVersion });
    } catch { /* Main records network failures; retry on timer, focus or network recovery. */ }
    finally { checking = false; }
  }
  const onFocus = () => { void check("focus"); };
  const onOnline = () => { void check("online"); };
  eventTarget.addEventListener("focus", onFocus);
  eventTarget.addEventListener("online", onOnline);
  const timer = globalThis.setInterval(() => { void check("interval"); }, AUTOMATIC_UPDATE_INTERVAL_MS);
  void check("startup");
  return () => {
    stopped = true;
    globalThis.clearInterval(timer);
    eventTarget.removeEventListener("focus", onFocus);
    eventTarget.removeEventListener("online", onOnline);
  };
}
