export function buildBaiduShareUrl(url: string, extractionCode?: string | null): string {
  const code = extractionCode?.trim();
  if (!url || !code) return url;

  try {
    const shareUrl = new URL(url);
    shareUrl.searchParams.set("pwd", code);
    return shareUrl.toString();
  } catch {
    return url;
  }
}
