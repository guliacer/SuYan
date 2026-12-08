import type { AppUpdateDownload } from "../../shared/updateDownloads";
export const SUYAN_UPDATE_CHANNELS = ["installer", "portable"] as const;
export type SuyanUpdateChannel = (typeof SUYAN_UPDATE_CHANNELS)[number];
export type SuyanInstallKind = "installer" | "portable";
export type UpdateBackupSources = { baidu: { url: string; extractionCode: string | null }; quark: { url: string } };
export type UpdateManifestPayload = {
  schemaVersion: 1;
  product: "suyan";
  channel: SuyanUpdateChannel;
  version: string;
  publishedAt: string;
  releaseNotes: string;
  downloads: AppUpdateDownload[];
  backupSources: UpdateBackupSources;
  githubReleaseUrl: string;
};
export type LatestUpdatePayload = {
  schemaVersion: 1;
  product: "suyan";
  version: string;
  channels: Partial<Record<SuyanUpdateChannel, { manifestUrl: string; manifestSha256: string }>>;
};
