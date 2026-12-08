import type { AppReleaseNotesEntry } from "../appVersion";

export function buildReleaseNotesHistory(
  entries: readonly AppReleaseNotesEntry[],
  latest?: AppReleaseNotesEntry | null,
): AppReleaseNotesEntry[] {
  const versions = new Map<string, AppReleaseNotesEntry>();
  for (const entry of [...entries, ...(latest ? [latest] : [])]) {
    const version = entry.version.replace(/^v/, "");
    if (!/^\d+\.\d+\.\d+$/.test(version)) continue;
    const previous = versions.get(version);
    if (!previous || entry.notes.trim()) versions.set(version, { version, notes: entry.notes });
  }
  return [...versions.values()].sort((left, right) => {
    const a = left.version.split(".").map(Number);
    const b = right.version.split(".").map(Number);
    return b[0] - a[0] || b[1] - a[1] || b[2] - a[2];
  });
}

export function formatReleaseNotes(notes: string, isEnglish: boolean): string {
  const normalized = notes.replace(/\r\n/g, "\n").replace(/<!--[\s\S]*?-->/g, "");
  const english = /<details\b[^>]*>\s*<summary\b[^>]*>[\s\S]*?English description[\s\S]*?<\/summary>([\s\S]*?)<\/details>/i.exec(normalized);
  let text = isEnglish && english ? english[1] : normalized.replace(/<details\b[^>]*>[\s\S]*?<\/details>/gi, "");
  const highlights = /^#{1,6}[ \t]+(?:主要更新|Highlights|更新内容)[ \t]*$/mi.exec(text);
  if (highlights?.index !== undefined) text = text.slice(highlights.index + highlights[0].length);
  text = text.split(/^#{1,6}[ \t]+(?:下载说明|升级提醒|Downloads|Upgrade notes)[ \t]*$/mi)[0];
  return text.replace(/^#{1,6}[ \t]+(?:素言|SuYan)[ \t]+v?\d+\.\d+\.\d+[^\n]*$/gmi, "")
    .replace(/^#{1,6}[ \t]+/gm, "").replace(/\*\*([^*]+)\*\*/g, "$1").replace(/\n{3,}/g, "\n\n").trim();
}
