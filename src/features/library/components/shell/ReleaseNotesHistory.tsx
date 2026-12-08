import { ChevronDown } from "lucide-react";
import { useLocale } from "@/components/LocaleProvider";
import { appReleaseHistory, type AppReleaseNotesEntry } from "../../appVersion";
import { buildReleaseNotesHistory, formatReleaseNotes } from "../../utils/releaseNotes";

type ReleaseNotesHistoryProps = {
  currentVersion: string;
  latest?: AppReleaseNotesEntry | null;
};

export function ReleaseNotesHistory({ currentVersion, latest }: ReleaseNotesHistoryProps) {
  const { isEnglish, t } = useLocale();
  const entries = buildReleaseNotesHistory(appReleaseHistory, latest);
  if (!entries.length) return <p className="text-xs leading-5 text-muted">{t("当前版本暂无更新日志。")}</p>;

  return (
    <div aria-label={t("版本更新历史")} className="grid max-h-80 gap-2 overflow-y-auto overscroll-contain pr-1 focus-visible:outline focus-visible:outline-primary" role="region" tabIndex={0}>
      {entries.map((entry, index) => (
        <details className="group rounded-lg border border-border bg-panel text-xs leading-5" key={entry.version} open={index === 0}>
          <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2 font-medium focus-visible:outline focus-visible:outline-primary [&::-webkit-details-marker]:hidden" tabIndex={0}>
            <span>v{entry.version}</span>
            {entry.version === currentVersion ? <span className="text-muted">{t("当前版本")}</span> : index === 0 ? <span className="text-primary">{t("最新版本")}</span> : null}
            <ChevronDown aria-hidden="true" className="ml-auto shrink-0 transition-transform group-open:rotate-180" size={14} />
          </summary>
          <pre className="whitespace-pre-wrap break-words border-t border-border px-3 py-2 font-sans text-muted">{formatReleaseNotes(entry.notes, isEnglish) || t("当前版本暂无更新日志。")}</pre>
        </details>
      ))}
    </div>
  );
}
