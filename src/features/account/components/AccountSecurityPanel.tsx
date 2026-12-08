import { useEffect } from "react";
import { ExternalLink, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { useLocale } from "@/components/LocaleProvider";
import { useAccountStore } from "../store/useAccountStore";
import type { AccountOperationError } from "../types/account";

/** The account center authenticates independently in the system browser. */
export function AccountSecurityPanel() {
  const { t, language } = useLocale();
  const user = useAccountStore((state) => state.user);
  const provider = useAccountStore((state) => state.provider);
  const identityVersion = useAccountStore((state) => state.identityVersion);
  const center = useAccountStore((state) => state.center);
  const loading = useAccountStore((state) => state.centerLoading);
  const error = useAccountStore((state) => state.centerError);
  const opening = useAccountStore((state) => state.managementOpening);
  const refresh = useAccountStore((state) => state.refreshAccountCenter);
  const openManagement = useAccountStore((state) => state.openAccountManagement);

  useEffect(() => { void refresh(); }, [identityVersion, user?.uid, refresh]);

  if (!user || provider !== "guli") return null;
  const current = center?.userUid === user.uid && center.identityVersion === identityVersion ? center : null;
  const security = current?.security;
  const applications = current?.applications;
  const formatTime = (value: string) => new Intl.DateTimeFormat(language === "en-US" ? "en-US" : "zh-CN", {
    dateStyle: "medium", timeStyle: "short",
  }).format(new Date(value));

  return (
    <>
      <section aria-label={t("统一账户与安全")} className="grid gap-3 rounded-2xl border border-border px-4 py-3" data-feature-guide="account-security">
        <div className="flex items-center justify-between gap-3">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-foreground"><ShieldCheck size={15} />{t("统一账户与安全")}</h3>
          <Button disabled={loading} icon={<RefreshCw className={loading ? "animate-spin" : undefined} size={13} />} size="sm" onClick={() => void refresh(true)}>
            {loading ? t("正在读取账户状态…") : t("刷新账户状态")}
          </Button>
        </div>
        <p className="break-words text-xs leading-5 text-muted">{t("应用内当前账号：{name}", { name: user.username })}</p>
        {error ? <CenterError error={error} /> : null}
        {current?.securityError ? <CenterError error={current.securityError} /> : null}
        {current?.profileError ? <CenterError error={current.profileError} /> : null}
        {security ? (
          <>
            <div className="grid gap-2 rounded-xl bg-background px-3 py-3 text-xs">
              <p className="flex justify-between gap-3"><span className="shrink-0 text-muted">{t("安全邮箱")}</span><span className="break-all text-right">{security.email || t("尚未绑定邮箱")}</span></p>
              <p className="flex justify-between gap-3"><span className="text-muted">{t("邮箱验证")}</span><span>{security.emailVerified ? t("已验证") : t("未验证")}</span></p>
              <p className="flex justify-between gap-3"><span className="text-muted">{t("密码状态")}</span><span>{security.passwordSet ? t("已设置密码") : t("尚未设置密码")}</span></p>
            </div>
            {!security.emailVerified ? (
              <p className="text-xs leading-5 text-muted">{t("请先在统一账户中心验证绑定原账号的安全邮箱，再设置密码。")}</p>
            ) : !security.passwordSet ? (
              <p className="text-xs leading-5 text-muted">{t("首次设密使用已验证邮箱的验证码，无需原密码。请在统一账户中心完成。")}</p>
            ) : (
              <p className="text-xs leading-5 text-muted">{t("密码和安全邮箱由统一账户中心管理，修改后可能需要重新登录素言。")}</p>
            )}
          </>
        ) : !loading && !error && !current?.securityError ? <p role="status" className="text-xs text-muted">{t("尚未读取安全状态。")}</p> : null}
        <Button disabled={!security || opening} icon={<ExternalLink size={14} />} maxWidth={false} onClick={() => void openManagement()}>
          {opening ? t("正在打开账户中心…") : t("统一账户与安全")}
        </Button>
        <p className="text-[11px] leading-5 text-muted">{t("系统浏览器中的账号中心独立登录，可能是另一个账号。操作前请核对其账号与用户 ID；返回素言后会重新读取状态。")}</p>
      </section>

      <section aria-label={t("使用过的应用")} className="grid gap-3 rounded-2xl border border-border px-4 py-3" data-feature-guide="account-applications">
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold text-foreground">{t("使用过的应用")}</h3>
          {applications ? <span className="text-xs text-muted">{t("{count} 个应用", { count: applications.length })}</span> : null}
        </div>
        <p className="text-[11px] leading-5 text-muted">{t("显示此账号成功登录或续期过的业务应用；首次记录不代表完整的历史首次登录时间。")}</p>
        {current?.applicationsError ? <CenterError error={current.applicationsError} /> : null}
        {loading && !applications ? <p className="text-xs text-muted" role="status">{t("正在读取应用记录…")}</p> : null}
        {applications?.length === 0 ? <p className="rounded-xl bg-background px-3 py-3 text-xs text-muted">{t("暂无使用过的应用记录。")}</p> : null}
        {applications && applications.length > 0 ? (
          <ul className="grid gap-2">
            {applications.map((application) => (
              <li className="grid gap-2 rounded-xl border border-border/80 bg-background px-3 py-3" key={application.clientId}>
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0"><p className="break-words text-xs font-medium">{application.name}</p><p className="mt-1 break-all font-mono text-[10px] text-muted">{application.clientId}</p></div>
                  <span className="shrink-0 rounded-full bg-panel px-2 py-1 text-[10px] text-muted">{!application.available ? t("已停用") : application.authorizationActive ? t("已授权") : t("历史使用")}</span>
                </div>
                <dl className="grid gap-1 text-[11px] text-muted">
                  <div className="flex justify-between gap-3"><dt>{t("首次记录")}</dt><dd className="text-right"><time dateTime={application.firstUsedAt}>{formatTime(application.firstUsedAt)}</time></dd></div>
                  <div className="flex justify-between gap-3"><dt>{t("最近使用")}</dt><dd className="text-right"><time dateTime={application.lastUsedAt}>{formatTime(application.lastUsedAt)}</time></dd></div>
                </dl>
              </li>
            ))}
          </ul>
        ) : null}
      </section>
    </>
  );
}

function CenterError({ error }: { error: AccountOperationError }) {
  const { t } = useLocale();
  const message = error.code === "ACCOUNT_SCOPE_INSUFFICIENT" || error.code === "ACCOUNT_LINK_SCOPE_INSUFFICIENT"
    ? "当前授权范围不足，请重新登录并授予账户资料权限。"
    : error.code === "ACCOUNT_MANAGEMENT_URL_INVALID"
      ? "统一账户管理地址无效，请稍后刷新重试。"
      : "账户状态暂时无法读取，登录状态已保留。请检查网络后重试。";
  return <p className="rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-xs leading-5 text-danger" role="alert">{t(message)}</p>;
}
