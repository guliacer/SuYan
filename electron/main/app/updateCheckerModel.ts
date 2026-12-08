import { UPDATE_PACKAGE_OPTIONS, normalizeUpdateDownloads, updatePackageFileName, type AppUpdateDownload } from "../../shared/updateDownloads";

export type AppUpdateStatus =
  | "up_to_date"
  | "update_available"
  | "no_releases"
  | "network_error";

export type AppUpdateCheckData = {
  status: AppUpdateStatus;
  currentVersion: string;
  latestVersion: string | null;
  releaseName: string | null;
  releaseUrl: string | null;
  publishedAt: string | null;
  message: string;
  source: "r2-manifest" | "github-api" | "github-atom" | "none";
  channel?: "installer" | "portable";
  downloads?: AppUpdateDownload[];
  backupSources?: { baidu: { url: string; extractionCode: string | null }; quark: { url: string } };
  releaseNotes?: string;
};

export type RemoteReleaseInfo = {
  downloads?: AppUpdateDownload[];
  version: string;
  releaseName: string | null;
  releaseUrl: string;
  publishedAt: string | null;
  source: "github-api" | "github-atom";
  releaseNotes?: string;
};

export const SUYAN_GITHUB_OWNER = "guliacer";
export const SUYAN_GITHUB_REPO = "SuYan";
export const SUYAN_GITHUB_REPO_URL = `https://github.com/${SUYAN_GITHUB_OWNER}/${SUYAN_GITHUB_REPO}`;
export const SUYAN_GITHUB_RELEASES_URL = `${SUYAN_GITHUB_REPO_URL}/releases`;
export const SUYAN_GITHUB_LATEST_API_URL = `https://api.github.com/repos/${SUYAN_GITHUB_OWNER}/${SUYAN_GITHUB_REPO}/releases/latest`;
export const SUYAN_GITHUB_RELEASES_ATOM_URL = `${SUYAN_GITHUB_RELEASES_URL}.atom`;

export function normalizeVersion(input: string): string {
  return input.trim().replace(/^v/i, "");
}

export function compareSemver(leftInput: string, rightInput: string): number {
  const parse = (input: string) => {
    const value = normalizeVersion(input).split("+")[0];
    const separator = value.indexOf("-");
    const core = (separator < 0 ? value : value.slice(0, separator)).split(".").map((part) => Number.parseInt(part, 10) || 0);
    const prerelease = separator < 0 ? [] : value.slice(separator + 1).split(".");
    return { core, prerelease };
  };
  const left = parse(leftInput);
  const right = parse(rightInput);
  for (let i = 0; i < Math.max(left.core.length, right.core.length); i += 1) {
    const a = left.core[i] ?? 0;
    const b = right.core[i] ?? 0;
    if (a !== b) return a > b ? 1 : -1;
  }
  if (left.prerelease.length === 0 && right.prerelease.length === 0) return 0;
  if (left.prerelease.length === 0) return 1;
  if (right.prerelease.length === 0) return -1;
  for (let i = 0; i < Math.max(left.prerelease.length, right.prerelease.length); i += 1) {
    const a = left.prerelease[i];
    const b = right.prerelease[i];
    if (a === b) continue;
    if (a === undefined) return -1;
    if (b === undefined) return 1;
    const numericA = /^\d+$/.test(a);
    const numericB = /^\d+$/.test(b);
    if (numericA && numericB) return Number(a) > Number(b) ? 1 : -1;
    if (numericA !== numericB) return numericA ? -1 : 1;
    return a > b ? 1 : -1;
  }
  return 0;
}

function isStableReleaseVersion(version: string): boolean {
  return /^\d+\.\d+\.\d+(?:\+[0-9A-Za-z.-]+)?$/.test(version);
}

export function parseGithubLatestReleaseJson(payload: unknown): RemoteReleaseInfo | null {
  if (!payload || typeof payload !== "object") {
    return null;
  }

  const record = payload as Record<string, unknown>;
  const tagName = typeof record.tag_name === "string" ? record.tag_name.trim() : "";
  if (!tagName || record.draft === true || record.prerelease === true || !isStableReleaseVersion(normalizeVersion(tagName))) {
    return null;
  }

  const htmlUrl =
    typeof record.html_url === "string" && record.html_url.trim().length > 0
      ? record.html_url.trim()
      : `${SUYAN_GITHUB_RELEASES_URL}/tag/${encodeURIComponent(tagName)}`;
  const releaseName = typeof record.name === "string" && record.name.trim().length > 0 ? record.name.trim() : null;
  const publishedAt =
    typeof record.published_at === "string" && record.published_at.trim().length > 0
      ? record.published_at.trim()
      : null;
  const releaseNotes = typeof record.body === "string" ? record.body.trim().slice(0, 80000) : "";

  return {
    version: normalizeVersion(tagName),
    releaseName,
    releaseUrl: htmlUrl,
    publishedAt,
    source: "github-api",
    downloads: normalizeUpdateDownloads(UPDATE_PACKAGE_OPTIONS.flatMap((option) => {
      const fileName = updatePackageFileName(normalizeVersion(tagName), option);
      const asset = Array.isArray(record.assets) ? record.assets.find((item: unknown) => item && typeof item === "object" && (item as Record<string, unknown>).name === fileName) as Record<string, unknown> | undefined : undefined;
      if (!asset || asset.state !== "uploaded") return [];
      return [{ ...option, fileName, url: asset.browser_download_url, bytes: asset.size, sha256: typeof asset.digest === "string" && /^sha256:[a-f0-9]{64}$/i.test(asset.digest) ? asset.digest.slice(7) : null }];
    }), normalizeVersion(tagName)),
    releaseNotes: releaseNotes || undefined,
  };
}

export function parseGithubReleasesAtom(xml: string): RemoteReleaseInfo | null {
  let latest: RemoteReleaseInfo | null = null;
  for (const match of xml.matchAll(/<entry\b[\s\S]*?<\/entry>/gi)) {
    const entry = match[0];
    const title = extractXmlTag(entry, "title");
    const link = extractAtomLink(entry) ?? extractXmlTag(entry, "id");
    const updated = extractXmlTag(entry, "updated") ?? extractXmlTag(entry, "published");
    const tag = link?.match(/\/releases\/tag\/([^/?#]+)/i)?.[1];
    let version: string | null;
    try { version = tag ? normalizeVersion(decodeURIComponent(tag)) : extractVersionToken(title ?? ""); }
    catch { continue; }
    if (!version || !isStableReleaseVersion(version)) continue;
    const notesMarkup = extractXmlTag(entry, "content") ?? extractXmlTag(entry, "summary");
    const releaseNotes = notesMarkup
      ?.replace(/<br\s*\/?\s*>/gi, "\n")
      .replace(/<\/(?:p|div|li|h[1-6])\s*>/gi, "\n")
      .replace(/<[^>]*>/g, "")
      .replace(/&nbsp;/gi, " ")
      .trim();
    const release: RemoteReleaseInfo = {
      version,
      releaseName: title,
      releaseUrl: link && /^https?:\/\//i.test(link) ? link : SUYAN_GITHUB_RELEASES_URL + "/tag/v" + version,
      publishedAt: updated,
      source: "github-atom",
      releaseNotes: releaseNotes || undefined,
    };
    if (!latest || compareSemver(release.version, latest.version) > 0) latest = release;
  }
  return latest;
}

export function buildUpdateCheckResult(
  currentVersionInput: string,
  release: RemoteReleaseInfo | null,
): AppUpdateCheckData {
  const currentVersion = normalizeVersion(currentVersionInput) || "0.0.0";

  if (!release) {
    return {
      status: "no_releases",
      currentVersion,
      latestVersion: null,
      releaseName: null,
      releaseUrl: SUYAN_GITHUB_RELEASES_URL,
      publishedAt: null,
      message: "GitHub 上暂无发布版本，当前已是本地可用版本。",
      source: "none",
    };
  }

  const comparison = compareSemver(release.version, currentVersion);
  if (comparison > 0) {
    return {
      status: "update_available",
      currentVersion,
      latestVersion: release.version,
      releaseName: release.releaseName,
      releaseUrl: release.releaseUrl,
      publishedAt: release.publishedAt,
      releaseNotes: release.releaseNotes,
      downloads: release.downloads,
      message: `发现新版本 v${release.version}，可前往 GitHub 下载。`,
      source: release.source,
    };
  }

  return {
    status: "up_to_date",
    currentVersion,
    latestVersion: release.version,
    releaseName: release.releaseName,
    releaseUrl: release.releaseUrl,
    publishedAt: release.publishedAt,
    releaseNotes: release.releaseNotes,
    downloads: release.downloads,
    message: `当前已是最新版本 v${currentVersion}。`,
    source: release.source,
  };
}

function extractXmlTag(xml: string, tagName: string): string | null {
  const match = xml.match(new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}>`, "i"));
  if (!match) {
    return null;
  }

  return decodeXmlEntities(match[1].replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1").trim());
}

function extractAtomLink(entryXml: string): string | null {
  const matches = entryXml.matchAll(/<link\b([^>]*)\/?>/gi);
  for (const match of matches) {
    const attrs = match[1] ?? "";
    const rel = /rel\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1] ?? "alternate";
    const href = /href\s*=\s*["']([^"']+)["']/i.exec(attrs)?.[1];
    if (href && (rel === "alternate" || rel === "self" || !/rel\s*=/i.test(attrs))) {
      return decodeXmlEntities(href.trim());
    }
  }

  return null;
}

function extractVersionToken(input: string): string | null {
  const match = input.match(/v?(\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?)/i);
  return match ? match[1] : null;
}

function decodeXmlEntities(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}
