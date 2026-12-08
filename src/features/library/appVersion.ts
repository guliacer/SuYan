import packageJson from "../../../package.json";

export type AppReleaseNotesEntry = { version: string; notes: string };
declare const __SUYAN_RELEASE_HISTORY__: AppReleaseNotesEntry[];

export const appVersion = packageJson.version;
export const appReleaseHistory = __SUYAN_RELEASE_HISTORY__;
export const appReleaseNotes = appReleaseHistory.find((entry) => entry.version === appVersion)?.notes ?? "";

export const suyanGithubRepoUrl = "https://github.com/guliacer/SuYan";
export const suyanGithubReleasesUrl = "https://github.com/guliacer/SuYan/releases";
export const suyanProjectWebsiteUrl = "https://suyan.guliacer.dpdns.org";
