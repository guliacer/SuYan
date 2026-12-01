/**
 * Gallery 深链（suyan://import?url=...）的解析与校验。
 * 保持纯函数、不依赖 Electron，便于单元测试。
 */
export const GALLERY_IMPORT_DEEPLINK_HOST = "import" as const;

/** 默认白名单：预览域名与 Gallery 正式根域。 */
const DEFAULT_ALLOWED_HOSTS = ["37l9v1std6lc27399up.traesite.cn", "guliacer.ggff.net"];

export function getAllowedGalleryHosts(): Set<string> {
  const configured = (process.env.SUYAN_GALLERY_IMPORT_HOSTS ?? "")
    .split(",")
    .map((host) => host.trim().toLowerCase())
    .filter(Boolean);
  return new Set([...DEFAULT_ALLOWED_HOSTS, ...configured]);
}

export function parseGalleryImportDeeplink(rawUrl: unknown): { downloadUrl: string } | null {
  if (typeof rawUrl !== "string" || !rawUrl.trim()) {
    return null;
  }

  let deeplink: URL;
  try {
    deeplink = new URL(rawUrl);
  } catch {
    return null;
  }

  if (
    deeplink.protocol !== "suyan:" ||
    deeplink.hostname !== GALLERY_IMPORT_DEEPLINK_HOST ||
    deeplink.username ||
    deeplink.password ||
    deeplink.port ||
    deeplink.hash ||
    (deeplink.pathname !== "" && deeplink.pathname !== "/")
  ) {
    return null;
  }

  const rawDownloadUrl = deeplink.searchParams.get("url");
  if (!rawDownloadUrl) {
    return null;
  }

  let downloadUrl: URL;
  try {
    downloadUrl = new URL(rawDownloadUrl);
  } catch {
    return null;
  }

  if (downloadUrl.protocol !== "https:" || downloadUrl.username || downloadUrl.password) {
    return null;
  }

  if (!getAllowedGalleryHosts().has(downloadUrl.hostname.toLowerCase())) {
    return null;
  }

  return { downloadUrl: downloadUrl.href };
}

export function isGalleryImportDeeplink(value: unknown): value is string {
  return parseGalleryImportDeeplink(value) !== null;
}

export function findGalleryImportDeeplink(values: readonly unknown[]): string | null {
  return values.find(isGalleryImportDeeplink) ?? null;
}
