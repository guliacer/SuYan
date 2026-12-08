export const UPDATE_PACKAGE_OPTIONS = [
  { id: "lite-installer", edition: "lite", kind: "installer", title: "安装版 · 无依赖", description: "适合已有组件或按需下载组件；运行安装程序，选择原软件目录即可升级。" },
  { id: "lite-portable", edition: "lite", kind: "portable", title: "便携版 · 无依赖", description: "无需安装，不含可选组件；退出软件后解压到原目录，保留 data 和 logs。" },
  { id: "full-installer", edition: "full", kind: "installer", title: "安装版 · 完整依赖", description: "附带本地媒体与识别组件；运行安装程序，选择原软件目录即可升级。" },
  { id: "full-portable", edition: "full", kind: "portable", title: "便携版 · 完整依赖", description: "无需安装，附带可选组件；退出软件后解压到原目录，保留 data 和 logs。" },
] as const;

export type UpdatePackageOption = (typeof UPDATE_PACKAGE_OPTIONS)[number];
export type AppUpdateDownload = {
  id: UpdatePackageOption["id"];
  edition: "lite" | "full";
  kind: "installer" | "portable";
  fileName: string;
  url: string;
  bytes: number;
  sha256: string | null;
};

export function updatePackageFileName(version: string, option: Pick<UpdatePackageOption, "edition" | "kind">): string {
  return `素言-v${version}-${option.kind === "installer" ? "安装版" : "便携版"}-${option.edition === "full" ? "完整依赖" : "无依赖"}.${option.kind === "installer" ? "exe" : "zip"}`;
}

export function normalizeUpdateDownloads(input: unknown, version: string): AppUpdateDownload[] {
  if (!Array.isArray(input) || input.length > 4 || !/^\d+\.\d+\.\d+$/.test(version)) return [];
  const result: AppUpdateDownload[] = [];
  for (const value of input) {
    if (!value || typeof value !== "object") continue;
    const entry = value as Record<string, unknown>;
    const option = UPDATE_PACKAGE_OPTIONS.find((item) => item.id === entry.id);
    if (!option || result.some((item) => item.id === option.id) || entry.edition !== option.edition || entry.kind !== option.kind || entry.fileName !== updatePackageFileName(version, option) || typeof entry.url !== "string" || !Number.isSafeInteger(entry.bytes) || (entry.bytes as number) <= 0 || (entry.bytes as number) > 8 * 1024 * 1024 * 1024) continue;
    if (entry.sha256 !== null && (typeof entry.sha256 !== "string" || !/^[a-f0-9]{64}$/i.test(entry.sha256))) continue;
    try {
      const url = new URL(entry.url);
      if (url.protocol !== "https:" || url.username || url.password || url.hash || decodeURIComponent(url.pathname.split("/").pop() || "") !== entry.fileName) continue;
      result.push({ id: option.id, edition: option.edition, kind: option.kind, fileName: entry.fileName, url: url.toString(), bytes: entry.bytes as number, sha256: typeof entry.sha256 === "string" ? entry.sha256.toLowerCase() : null });
    } catch { /* Ignore incomplete or unsafe download metadata. */ }
  }
  return UPDATE_PACKAGE_OPTIONS.flatMap((option) => result.filter((entry) => entry.id === option.id));
}
