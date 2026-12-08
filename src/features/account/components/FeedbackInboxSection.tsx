import { useEffect, useState } from "react";
import { AlertCircle, Inbox, Mail, RefreshCw } from "lucide-react";
import { AppDialog, DialogCloseButton } from "@/components/ui/AppDialog";
import { Button } from "@/components/ui/Button";
import { useLocale } from "@/components/LocaleProvider";
import { useAccountStore } from "../store/useAccountStore";
import type { FeedbackMessage } from "../types/feedback";

export function FeedbackInboxSection() {
  const { t, language } = useLocale();
  const snapshot = useAccountStore((state) => state.feedbackInbox);
  const loading = useAccountStore((state) => state.feedbackInboxLoading);
  const error = useAccountStore((state) => state.feedbackInboxError);
  const readingId = useAccountStore((state) => state.feedbackMessageReadingId);
  const refresh = useAccountStore((state) => state.refreshFeedbackInbox);
  const markRead = useAccountStore((state) => state.readFeedbackMessage);
  const [selected, setSelected] = useState<FeedbackMessage | null>(null);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  async function openMessage(message: FeedbackMessage): Promise<void> {
    const result = await markRead(message.id);
    if (result) setSelected(result);
  }

  return (
    <>
      <section className="grid gap-2 rounded-2xl border border-border px-4 py-3" aria-label={t("反馈回复")}>
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2">
            <Mail size={15} className="shrink-0 text-primary" />
            <p className="text-xs font-medium text-muted">{t("反馈回复")}</p>
            {snapshot?.unreadCount ? (
              <span className="rounded-full bg-danger px-2 py-0.5 text-[10px] font-semibold text-white">
                {snapshot.unreadCount > 99 ? "99+" : snapshot.unreadCount}
              </span>
            ) : null}
          </div>
          <Button
            className="min-h-8 shrink-0 px-2.5 py-1.5 text-xs"
            disabled={loading}
            icon={<RefreshCw size={13} className={loading ? "animate-spin" : ""} />}
            size="sm"
            onClick={() => void refresh(true)}
          >
            {t("刷新消息")}
          </Button>
        </div>

        {error ? (
          <div className="flex items-start gap-2 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger" role="alert">
            <AlertCircle className="mt-0.5 shrink-0" size={14} />
            <span className="min-w-0 break-words">{error.message}</span>
          </div>
        ) : null}

        {loading && !snapshot ? (
          <p className="py-3 text-center text-xs text-muted">{t("正在检查反馈回复...")}</p>
        ) : snapshot?.messages.length ? (
          <div className="grid gap-1.5">
            {snapshot.messages.map((message) => (
              <button
                key={message.id}
                className="flex min-w-0 items-center gap-3 rounded-xl border border-border/70 bg-background px-3 py-2.5 text-left transition hover:border-primary/35 hover:bg-primary/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/35"
                disabled={readingId !== null}
                type="button"
                onClick={() => void openMessage(message)}
              >
                <span className={`relative flex size-8 shrink-0 items-center justify-center rounded-lg ${message.readAt ? "bg-panel text-muted" : "bg-primary-soft text-primary"}`}>
                  <Mail size={15} />
                  {!message.readAt ? <span className="absolute -right-0.5 -top-0.5 size-2 rounded-full bg-danger ring-2 ring-background" /> : null}
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-xs font-semibold text-foreground">{message.title || t("反馈回复")}</span>
                  <span className="mt-1 block truncate text-[11px] text-muted">{message.body}</span>
                </span>
                <time className="shrink-0 text-[10px] text-muted" dateTime={message.createdAt}>
                  {formatMessageDate(message.createdAt, language)}
                </time>
              </button>
            ))}
          </div>
        ) : (
          <div className="flex items-center gap-3 rounded-xl border border-dashed border-border bg-background px-3 py-4 text-xs text-muted">
            <Inbox className="shrink-0" size={17} />
            <span>{loading ? t("正在检查反馈回复...") : t("暂时没有反馈回复。")}</span>
          </div>
        )}
      </section>

      {selected ? (
        <AppDialog
          overlayClassName="z-[240] px-4 py-8"
          panelClassName="flex max-h-[min(620px,calc(100vh-1rem))] w-full max-w-xl flex-col"
          titleId="feedback-message-dialog-title"
          onClose={() => setSelected(null)}
        >
          <header className="flex items-start gap-3 border-b border-border px-5 py-4">
            <span className="mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary-soft text-primary"><Mail size={17} /></span>
            <div className="min-w-0 flex-1">
              <h2 id="feedback-message-dialog-title" className="break-words text-base font-semibold text-foreground">{selected.title || t("反馈回复")}</h2>
              <time className="mt-1 block text-xs text-muted" dateTime={selected.createdAt}>{formatMessageDate(selected.createdAt, language, true)}</time>
            </div>
            <DialogCloseButton onClick={() => setSelected(null)} />
          </header>
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-5">
            <p className="whitespace-pre-wrap break-words text-sm leading-7 text-foreground">{selected.body}</p>
          </div>
          <footer className="flex justify-end border-t border-border px-5 py-4">
            <Button variant="secondary" onClick={() => setSelected(null)}>{t("关闭")}</Button>
          </footer>
        </AppDialog>
      ) : null}
    </>
  );
}

export function FeedbackInboxDialog({ onClose }: { onClose: () => void }) {
  const { t } = useLocale();
  return (
    <AppDialog
      panelClassName="flex max-h-[min(760px,calc(100vh-1rem))] min-h-0 w-full max-w-lg flex-col"
      titleId="feedback-inbox-dialog-title"
      onClose={onClose}
    >
      <header className="flex items-center justify-between gap-3 border-b border-border px-5 py-4">
        <div className="flex items-center gap-2">
          <Mail className="text-primary" size={18} />
          <h2 id="feedback-inbox-dialog-title" className="text-base font-semibold text-foreground">{t("反馈回复")}</h2>
        </div>
        <DialogCloseButton onClick={onClose} />
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto p-4">
        <FeedbackInboxSection />
      </div>
    </AppDialog>
  );
}

function formatMessageDate(value: string, language: "zh-CN" | "en-US", withTime = false): string {
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return language === "en-US" ? "Unknown date" : "未知时间";
  return date.toLocaleString(language, withTime ? undefined : { year: "numeric", month: "2-digit", day: "2-digit" });
}
