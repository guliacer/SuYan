import { create } from "zustand";
import type {
  AccountCenterSnapshot,
  AccountPublicStatus,
  AccountExternalProviderId,
  AccountLoginProviderId,
  AccountLoginMethod,
  AccountOAuthProfileSelection,
  AccountOAuthConfirmation,
  AccountOAuthPurpose,
  AccountOAuthStartOptions,
  AccountDeviceAuthorization,
  AccountRegistrationResult,
  AccountProviderId,
  AccountProfileUpdateInput,
  AccountStatus,
  AccountUser,
  EmailLoginInput,
  EmailRegisterInput,
} from "../types/account";
import type { FeedbackInboxSnapshot } from "../types/feedback";
import { ACCOUNT_ERROR_CODES } from "../types/account";

/**
 * 渲染层账号状态（方案 §十二）：React 只关心「是否登录 / 是谁 / 头像」，
 * 不接触 token / OAuth code / PKCE / HTTP——那些全部留在主进程 AccountService。
 * 状态变化由主进程 account:status-changed 事件推送，本地操作后也主动拉取。
 */

export type AccountActionError = { code: string; message: string } | null;

export type AccountSubmittingAction =
  | "loginEmail" | "registerEmail" | "loginOAuth" | "linkOAuth" | "confirmOAuth"
  | "selectOAuthAvatar" | "cancelOAuth" | "refreshAccount" | "updateProfile"
  | "chooseAvatar" | "removeAvatar" | "unlinkIdentity" | "logout";

type AccountState = {
  identityVersion: number;
  center: AccountCenterSnapshot | null;
  centerLoading: boolean;
  centerError: AccountActionError;
  managementOpening: boolean;
  feedbackInbox: FeedbackInboxSnapshot | null;
  feedbackInboxLoading: boolean;
  feedbackInboxError: AccountActionError;
  feedbackMessageReadingId: string | null;
  status: AccountStatus;
  user: AccountUser | null;
  provider: AccountProviderId | null;
  loginProvider: AccountLoginProviderId | null;
  lastLoginMethod: AccountLoginMethod | null;
  activeOAuthProvider: AccountLoginProviderId | null;
  oauthPurpose: AccountOAuthPurpose | null;
  /** 授权页已交给系统默认浏览器，等待 suyan:// 回调完成。 */
  oauthPendingProvider: AccountLoginProviderId | null;
  /** 当前浏览器授权事务的失效时间（毫秒时间戳）。 */
  oauthExpiresAt: number | null;
  oauthDevice: AccountDeviceAuthorization | null;
  /** OAuth 回调返回的身份，用户确认前不会成为当前登录用户。 */
  oauthConfirmation: AccountOAuthConfirmation | null;
  /** 最近一次登录/注册/OAuth 操作的结构化错误（按 code 判断，不按 message）。 */
  error: AccountActionError;
  isSubmitting: boolean;
  /** Shared busy state disables controls; only this action owns its progress text. */
  submittingAction: AccountSubmittingAction | null;
  /** 账号登录/注册对话框是否打开（供 LibraryView 隐藏 WebContentsView 浮层）。 */
  dialogOpen: boolean;

  initialize: () => Promise<void>;
  loginEmail: (input: EmailLoginInput) => Promise<void>;
  registerEmail: (
    input: EmailRegisterInput,
  ) => Promise<AccountRegistrationResult | null>;
  loginOAuth: (
    provider: AccountLoginProviderId,
    options?: AccountOAuthStartOptions,
  ) => Promise<void>;
  linkOAuth: (
    provider: AccountExternalProviderId,
    options?: AccountOAuthStartOptions,
  ) => Promise<void>;
  confirmOAuth: (selection?: AccountOAuthProfileSelection) => Promise<void>;
  selectOAuthAvatar: () => Promise<string | null>;
  cancelOAuth: () => Promise<void>;
  refreshAccount: () => Promise<void>;
  refreshAccountCenter: (force?: boolean) => Promise<void>;
  refreshFeedbackInbox: (force?: boolean) => Promise<void>;
  readFeedbackMessage: (id: string) => Promise<import("../types/feedback").FeedbackMessage | null>;
  openAccountManagement: () => Promise<void>;
  updateProfile: (input: AccountProfileUpdateInput) => Promise<void>;
  chooseAvatar: () => Promise<void>;
  removeAvatar: () => Promise<void>;
  unlinkIdentity: (provider: AccountExternalProviderId) => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
  setDialogOpen: (open: boolean) => void;
};

function extractError(error: unknown): { code: string; message: string } {
  if (error && typeof error === "object") {
    const record = error as Record<string, unknown>;
    const code =
      typeof record.code === "string" ? record.code : "ACCOUNT_UNKNOWN";
    const message =
      typeof record.message === "string"
        ? record.message
        : "账号操作失败，请稍后重试。";
    return { code, message };
  }
  return { code: "ACCOUNT_UNKNOWN", message: "账号操作失败，请稍后重试。" };
}

export const useAccountStore = create<AccountState>((set, get) => {
  let oauthExpiryTimer: ReturnType<typeof setTimeout> | null = null;
  let accountStatusUnsubscribe: (() => void) | null = null;
  let feedbackPollTimer: number | null = null;
  let identityGeneration = 0;
  let mainIdentityVersion = -1;
  let centerInFlight: { generation: number; promise: Promise<void> } | null = null;
  let feedbackInFlight: { generation: number; key: string; promise: Promise<void> } | null = null;
  let lastResumeAt = 0;
  let resumeInFlight: Promise<void> | null = null;

  function acceptStatus(status: AccountPublicStatus): boolean {
    const incomingVersion = status.identityVersion ?? mainIdentityVersion;
    if (incomingVersion < mainIdentityVersion) return false;
    if (incomingVersion !== mainIdentityVersion || status.user?.uid !== get().user?.uid || status.provider !== get().provider) {
      identityGeneration += 1;
      centerInFlight = null;
      set({
        center: null, centerLoading: false, centerError: null, managementOpening: false,
        feedbackInbox: null, feedbackInboxLoading: false, feedbackInboxError: null, feedbackMessageReadingId: null,
        isSubmitting: false, submittingAction: null,
      });
    }
    mainIdentityVersion = incomingVersion;
    set({ identityVersion: Math.max(0, incomingVersion) });
    return true;
  }

  function applyAccountStatus(status: AccountPublicStatus): void {
    const current = get();
    const preserveAuthorization = (status.identityVersion ?? mainIdentityVersion) === mainIdentityVersion
      && status.user?.uid === current.user?.uid && status.provider === current.provider
      && !status.error && !status.pendingOAuthConfirmation
      && Boolean(current.oauthPurpose);
    if (!acceptStatus(status)) return;
    if (preserveAuthorization) {
      // A background nickname/avatar update must not cancel an explicit switch.
      set({ status: status.status, user: status.user, provider: status.provider,
        loginProvider: status.loginProvider ?? null, lastLoginMethod: status.lastLoginMethod ?? null });
      return;
    }
    clearOAuthExpiryTimer();
    set({
      status: status.status,
      user: status.user,
      provider: status.provider,
      loginProvider: status.loginProvider ?? null,
      lastLoginMethod: status.lastLoginMethod ?? null,
      oauthConfirmation: status.pendingOAuthConfirmation ?? null,
      oauthPurpose: status.pendingOAuthConfirmation?.purpose ?? null,
      error: status.error ?? null,
      isSubmitting: false, submittingAction: null,
      activeOAuthProvider: null,
      oauthPendingProvider: null,
      oauthExpiresAt: null,
      oauthDevice: null,
    });
    void get().refreshFeedbackInbox(true);
  }

  function resumeAccountCenter(): void {
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;
    if (resumeInFlight || Date.now() - lastResumeAt < 1000) return;
    lastResumeAt = Date.now();
    const requestGeneration = identityGeneration;
    const pending = (async () => {
      try {
        // This reads main-process state only; it never exchanges a refresh token.
        // Recover a login completion missed while the browser had focus.
        const result = await window.suyanApi.accountGetStatus();
        if (requestGeneration !== identityGeneration) return;
        if (result.ok) {
          const current = get();
          if ((result.data.identityVersion ?? mainIdentityVersion) !== mainIdentityVersion
              || result.data.status !== current.status
              || result.data.user?.uid !== current.user?.uid
              || result.data.provider !== current.provider) {
            applyAccountStatus(result.data);
          }
          // An unchanged status must not erase a login still awaiting approval.
        }
      } catch {
        // A temporary IPC failure leaves the current session and login UI intact.
        return;
      }
      await get().refreshAccountCenter();
      await get().refreshFeedbackInbox();
    })();
    resumeInFlight = pending;
    const finish = () => { if (resumeInFlight === pending) resumeInFlight = null; };
    void pending.then(finish, finish);
  }

  function clearOAuthExpiryTimer(): void {
    if (oauthExpiryTimer !== null) {
      clearTimeout(oauthExpiryTimer);
      oauthExpiryTimer = null;
    }
  }

  function scheduleOAuthExpiry(
    provider: AccountLoginProviderId,
    expiresAt: number,
    purpose: AccountOAuthPurpose,
  ): void {
    clearOAuthExpiryTimer();
    const requestGeneration = identityGeneration;
    const delay = Math.max(0, expiresAt - Date.now());
    oauthExpiryTimer = setTimeout(() => {
      oauthExpiryTimer = null;
      const current = get();
      if (
        current.oauthPendingProvider !== provider ||
        current.oauthExpiresAt !== expiresAt ||
        current.oauthPurpose !== purpose ||
        current.isSubmitting
      ) {
        return;
      }

      set({ isSubmitting: true, submittingAction: "cancelOAuth" });
      void window.suyanApi.accountCancelOAuth()
        .then((result) => {
          if (requestGeneration !== identityGeneration || get().oauthPendingProvider !== provider || get().oauthExpiresAt !== expiresAt) {
            return;
          }
          if (!result.ok) {
            set({
              isSubmitting: false, submittingAction: null,
              error: result.error,
            });
            return;
          }
          set({
            isSubmitting: false, submittingAction: null,
            activeOAuthProvider: null,
            oauthPendingProvider: null,
            oauthExpiresAt: null,
            oauthDevice: null,
            oauthPurpose: null,
            error: {
              code: ACCOUNT_ERROR_CODES.OAUTH_EXPIRED,
              message: purpose === "link" ? "等待关联已超时，请刷新账户资料查看结果。" : "授权已过期，请重新选择登录方式。",
            },
          });
        })
        .catch((error) => {
          if (requestGeneration !== identityGeneration || get().oauthPendingProvider !== provider || get().oauthExpiresAt !== expiresAt) {
            return;
          }
          set({
            isSubmitting: false, submittingAction: null,
            error: extractError(error),
          });
        });
    }, delay);

    // Vitest/Node timers should not keep the test worker alive; browsers ignore this branch.
    (oauthExpiryTimer as unknown as { unref?: () => void } | null)?.unref?.();
  }

  function ensureAccountStatusListener(): void {
    if (accountStatusUnsubscribe) {
      return;
    }

    accountStatusUnsubscribe = window.suyanApi.onAccountStatusChanged(applyAccountStatus);
    window.addEventListener("focus", resumeAccountCenter);
    document.addEventListener("visibilitychange", resumeAccountCenter);
    feedbackPollTimer = window.setInterval(() => {
      if (document.visibilityState !== "hidden") void get().refreshFeedbackInbox();
    }, 60_000);
  }

  return {
    identityVersion: 0,
    center: null, centerLoading: false, centerError: null, managementOpening: false,
    feedbackInbox: null, feedbackInboxLoading: false, feedbackInboxError: null, feedbackMessageReadingId: null,
    status: "initializing",
    user: null,
    provider: null,
    loginProvider: null,
    lastLoginMethod: null,
    activeOAuthProvider: null,
    oauthPurpose: null,
    oauthPendingProvider: null,
    oauthExpiresAt: null,
    oauthDevice: null,
    oauthConfirmation: null,
    error: null,
    isSubmitting: false, submittingAction: null,
    dialogOpen: false,

    initialize: async () => {
    const requestGeneration = identityGeneration;
      ensureAccountStatusListener();
      set({ status: "initializing" });
      try {
        const result = await window.suyanApi.accountGetStatus();
        if (requestGeneration !== identityGeneration) return;
        if (result.ok) {
          if (!acceptStatus(result.data)) return;
          clearOAuthExpiryTimer();
          set({
            status: result.data.status,
            user: result.data.user,
            provider: result.data.provider,
            loginProvider: result.data.loginProvider ?? null,
            lastLoginMethod: result.data.lastLoginMethod ?? null,
            oauthConfirmation: result.data.pendingOAuthConfirmation ?? null,
            oauthPurpose: result.data.pendingOAuthConfirmation?.purpose ?? null,
            error: result.data.error ?? null,
            oauthPendingProvider: null,
            oauthExpiresAt: null,
            oauthDevice: null,
          });
        } else {
          clearOAuthExpiryTimer();
          set({
            status: "unauthenticated",
            user: null,
            provider: null,
            loginProvider: null,
            oauthConfirmation: null,
            error: null,
            oauthPendingProvider: null,
            oauthExpiresAt: null,
            oauthDevice: null,
            oauthPurpose: null,
          });
        }
      } catch {
        if (requestGeneration !== identityGeneration) return;
        clearOAuthExpiryTimer();
        set({
          status: "unauthenticated",
          user: null,
          provider: null,
          loginProvider: null,
          oauthConfirmation: null,
          error: null,
          oauthPendingProvider: null,
          oauthExpiresAt: null,
          oauthDevice: null,
          oauthPurpose: null,
        });
      }
      if (requestGeneration === identityGeneration) void get().refreshFeedbackInbox(true);
    },

  loginEmail: async (input) => {
    const requestGeneration = identityGeneration;
    if (get().isSubmitting) return;
    clearOAuthExpiryTimer();
    set({
      isSubmitting: true, submittingAction: "loginEmail",
      error: null,
      oauthPendingProvider: null,
      oauthExpiresAt: null,
      oauthDevice: null,
      oauthPurpose: null,
      oauthConfirmation: null,
    });
    try {
      const result = await window.suyanApi.accountLoginEmail(input);
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthPendingProvider: null,
        oauthExpiresAt: null,
        oauthDevice: null,
        oauthPurpose: null,
        oauthConfirmation: null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  registerEmail: async (input) => {
    const requestGeneration = identityGeneration;
    if (get().isSubmitting) return null;
    clearOAuthExpiryTimer();
    set({
      isSubmitting: true, submittingAction: "registerEmail",
      error: null,
      oauthPendingProvider: null,
      oauthExpiresAt: null,
      oauthDevice: null,
      oauthPurpose: null,
      oauthConfirmation: null,
    });
    try {
      const result = await window.suyanApi.accountRegisterEmail(input);
      if (requestGeneration !== identityGeneration) return null;
      if (!result.ok) {
        set({ error: result.error });
        return null;
      }
      if ("verificationRequired" in result.data) {
        return result.data;
      }
      if (!acceptStatus(result.data)) return null;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthPendingProvider: null,
        oauthExpiresAt: null,
        oauthDevice: null,
        oauthPurpose: null,
        oauthConfirmation: null,
      });
      return null;
    } catch (error) {
      if (requestGeneration !== identityGeneration) return null;
      set({ error: extractError(error) });
      return null;
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  loginOAuth: async (provider, options) => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (current.oauthPendingProvider) {
      set({
        error: {
          code: ACCOUNT_ERROR_CODES.OAUTH_IN_PROGRESS,
          message: "已有一个账号操作正在授权，请完成或取消当前操作。",
        },
      });
      return;
    }
    if (current.oauthConfirmation) {
      set({
        error: {
          code: ACCOUNT_ERROR_CODES.OAUTH_IN_PROGRESS,
          message: "已有一个账号操作待确认，请先确认或取消当前操作。",
        },
      });
      return;
    }
    if (current.isSubmitting) {
      return;
    }
    clearOAuthExpiryTimer();
    set({
      isSubmitting: true, submittingAction: "loginOAuth",
      error: null,
      activeOAuthProvider: provider,
      oauthPurpose: "login",
      oauthPendingProvider: null,
      oauthExpiresAt: null,
      oauthDevice: null,
      oauthConfirmation: null,
    });
    try {
      const result = options
        ? await window.suyanApi.accountStartOAuth(provider, options)
        : await window.suyanApi.accountStartOAuth(provider);
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({
          error: result.error,
          oauthPurpose: null,
          oauthPendingProvider: null,
          oauthExpiresAt: null,
          oauthDevice: null,
        });
      } else {
        const expiresAt = result.data.expiresAt;
        if (!Number.isFinite(expiresAt)) {
          set({
            error: {
              code: ACCOUNT_ERROR_CODES.OAUTH_STATE_INVALID,
              message: "登录事务无效，请重新选择登录方式。",
            },
            oauthPendingProvider: null,
            oauthExpiresAt: null,
            oauthDevice: null,
            oauthPurpose: null,
          });
        } else {
          const currentState = get();
          if (currentState.oauthConfirmation || currentState.error || currentState.oauthPurpose !== "login") {
            return;
          }
          set({ oauthPendingProvider: provider, oauthExpiresAt: expiresAt, oauthDevice: result.data.device ?? null });
          scheduleOAuthExpiry(provider, expiresAt, "login");
        }
      }
      // 浏览器回调由主进程协议处理；成功或失败都会经 onAccountStatusChanged 回到这里。
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null, activeOAuthProvider: null });
    }
  },

  linkOAuth: async (provider, options) => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (current.status !== "authenticated" || !current.user) {
      set({
        error: {
          code: ACCOUNT_ERROR_CODES.NOT_LOGGED_IN,
          message: "请先登录当前账号，再绑定其他登录方式。",
        },
      });
      return;
    }
    if (current.oauthPendingProvider || current.oauthConfirmation) {
      set({
        error: {
          code: ACCOUNT_ERROR_CODES.OAUTH_IN_PROGRESS,
          message: "已有一个账号操作正在进行，请完成或取消当前操作。",
        },
      });
      return;
    }
    if (current.isSubmitting) {
      return;
    }

    clearOAuthExpiryTimer();
    set({
      isSubmitting: true, submittingAction: "linkOAuth",
      error: null,
      activeOAuthProvider: provider,
      oauthPurpose: "link",
      oauthPendingProvider: null,
      oauthExpiresAt: null,
      oauthDevice: null,
      oauthConfirmation: null,
    });
    try {
      const result = options
        ? await window.suyanApi.accountStartOAuthLink(provider, options)
        : await window.suyanApi.accountStartOAuthLink(provider);
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({
          error: result.error,
          activeOAuthProvider: null,
          oauthPurpose: null,
          oauthPendingProvider: null,
          oauthExpiresAt: null,
          oauthDevice: null,
        });
        return;
      }

      const expiresAt = result.data.expiresAt;
      if (!Number.isFinite(expiresAt)) {
        set({
          error: {
            code: ACCOUNT_ERROR_CODES.OAUTH_STATE_INVALID,
            message: "绑定事务无效，请重新选择登录方式。",
          },
          activeOAuthProvider: null,
          oauthPurpose: null,
          oauthPendingProvider: null,
          oauthExpiresAt: null,
          oauthDevice: null,
        });
        return;
      }

      set({ oauthPendingProvider: provider, oauthExpiresAt: expiresAt });
      scheduleOAuthExpiry(provider, expiresAt, "link");
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({
        error: extractError(error),
        activeOAuthProvider: null,
        oauthPurpose: null,
        oauthPendingProvider: null,
        oauthExpiresAt: null,
        oauthDevice: null,
      });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null, activeOAuthProvider: null });
    }
  },

  confirmOAuth: async (selection) => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.oauthConfirmation || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "confirmOAuth", error: null });
    try {
      const result = await window.suyanApi.accountConfirmOAuth(selection);
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        activeOAuthProvider: null,
        oauthPendingProvider: null,
        oauthExpiresAt: null,
        oauthDevice: null,
        oauthPurpose: null,
        oauthConfirmation: null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  selectOAuthAvatar: async () => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.oauthConfirmation || current.isSubmitting) {
      return null;
    }
    set({ isSubmitting: true, submittingAction: "selectOAuthAvatar", error: null });
    try {
      const result = await window.suyanApi.accountSelectOAuthAvatar();
      if (requestGeneration !== identityGeneration) return null;
      if (!result.ok) {
        set({ error: result.error });
        return null;
      }
      return result.data.selected ? result.data.previewUrl ?? null : null;
    } catch (error) {
      if (requestGeneration !== identityGeneration) return null;
      set({ error: extractError(error) });
      return null;
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  cancelOAuth: async () => {
    const requestGeneration = identityGeneration;
    const current = get();
    if ((!current.oauthPendingProvider && !current.oauthConfirmation) || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "cancelOAuth", error: null });
    try {
      const result = await window.suyanApi.accountCancelOAuth();
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      clearOAuthExpiryTimer();
      set({
        oauthPendingProvider: null,
        oauthExpiresAt: null,
        oauthDevice: null,
        activeOAuthProvider: null,
        oauthPurpose: null,
        oauthConfirmation: null,
        error: result.data.cancelled
          ? null
          : {
              code: ACCOUNT_ERROR_CODES.OAUTH_EXPIRED,
              message: "授权已过期，请重新选择登录方式。",
            },
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  refreshAccount: async () => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "refreshAccount", error: null });
    try {
      const result = await window.suyanApi.accountRefresh();
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthConfirmation: result.data.pendingOAuthConfirmation ?? null,
        oauthPurpose: result.data.pendingOAuthConfirmation?.purpose ?? null,
        error: result.data.error ?? null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  refreshAccountCenter: (force = false) => {
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.provider !== "guli") return Promise.resolve();
    const generation = identityGeneration;
    if (centerInFlight?.generation === generation) return centerInFlight.promise;
    const userUid = current.user.uid;
    set({ centerLoading: true, centerError: null });
    const promise = (async () => {
      try {
        const result = await window.suyanApi.accountReadCenter(force);
        if (generation !== identityGeneration || get().user?.uid !== userUid) return;
        if (!result.ok) { set({ centerError: result.error }); return; }
        if (result.data.userUid !== userUid || result.data.identityVersion !== get().identityVersion) return;
        set({ center: result.data, centerError: null });
      } catch (error) {
        if (generation === identityGeneration) set({ centerError: extractError(error) });
      } finally {
        if (generation === identityGeneration) set({ centerLoading: false });
      }
    })().finally(() => { if (centerInFlight?.promise === promise) centerInFlight = null; });
    centerInFlight = { generation, promise };
    return promise;
  },

  refreshFeedbackInbox: (force = false) => {
    const current = get();
    if (current.status === "initializing") return Promise.resolve();
    const generation = identityGeneration;
    const key = current.status === "authenticated" && current.user ? `account:${current.user.uid}` : "device";
    if (feedbackInFlight?.generation === generation && feedbackInFlight.key === key) return feedbackInFlight.promise;
    set({ feedbackInboxLoading: true, feedbackInboxError: null });
    const promise = (async () => {
      try {
        const result = await window.suyanApi.accountReadFeedbackInbox(force);
        if (generation !== identityGeneration) return;
        if (!result.ok) { set({ feedbackInboxError: result.error }); return; }
        set({ feedbackInbox: result.data, feedbackInboxError: null });
      } catch (error) {
        if (generation === identityGeneration) set({ feedbackInboxError: extractError(error) });
      } finally {
        if (generation === identityGeneration) set({ feedbackInboxLoading: false });
      }
    })().finally(() => {
      if (feedbackInFlight?.promise === promise) feedbackInFlight = null;
    });
    feedbackInFlight = { generation, key, promise };
    return promise;
  },

  readFeedbackMessage: async (id) => {
    const current = get();
    if (current.status === "initializing" || current.feedbackMessageReadingId) return null;
    const generation = identityGeneration;
    set({ feedbackMessageReadingId: id, feedbackInboxError: null });
    try {
      const result = await window.suyanApi.accountReadFeedbackMessage(id);
      if (generation !== identityGeneration) return null;
      if (!result.ok) { set({ feedbackInboxError: result.error }); return null; }
      const existing = get().feedbackInbox;
      set({
        feedbackInbox: {
          messages: existing?.messages.map((message) => message.id === result.data.message.id ? result.data.message : message) ?? [result.data.message],
          unreadCount: result.data.unreadCount,
        },
      });
      return result.data.message;
    } catch (error) {
      if (generation === identityGeneration) set({ feedbackInboxError: extractError(error) });
      return null;
    } finally {
      if (generation === identityGeneration) set({ feedbackMessageReadingId: null });
    }
  },

  openAccountManagement: async () => {
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.managementOpening) return;
    const generation = identityGeneration;
    set({ managementOpening: true, centerError: null });
    try {
      const result = await window.suyanApi.accountOpenManagement();
      if (generation !== identityGeneration) return;
      if (!result.ok) set({ centerError: result.error });
    } catch (error) {
      if (generation === identityGeneration) set({ centerError: extractError(error) });
    } finally {
      if (generation === identityGeneration) set({ managementOpening: false });
    }
  },

  updateProfile: async (input) => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "updateProfile", error: null });
    try {
      const result = await window.suyanApi.accountUpdateProfile(input);
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthConfirmation: result.data.pendingOAuthConfirmation ?? null,
        oauthPurpose: result.data.pendingOAuthConfirmation?.purpose ?? null,
        error: result.data.error ?? null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  chooseAvatar: async () => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "chooseAvatar", error: null });
    try {
      const result = await window.suyanApi.accountChooseAvatar();
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (result.data) {
        if (!acceptStatus(result.data)) return;
        set({
          status: result.data.status,
          user: result.data.user,
          provider: result.data.provider,
          loginProvider: result.data.loginProvider ?? null,
          lastLoginMethod: result.data.lastLoginMethod ?? null,
          oauthConfirmation: result.data.pendingOAuthConfirmation ?? null,
          oauthPurpose: result.data.pendingOAuthConfirmation?.purpose ?? null,
          error: result.data.error ?? null,
        });
      }
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  removeAvatar: async () => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "removeAvatar", error: null });
    try {
      const result = await window.suyanApi.accountRemoveAvatar();
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthConfirmation: result.data.pendingOAuthConfirmation ?? null,
        oauthPurpose: result.data.pendingOAuthConfirmation?.purpose ?? null,
        error: result.data.error ?? null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  unlinkIdentity: async (provider) => {
    const requestGeneration = identityGeneration;
    const current = get();
    if (!current.user || current.status !== "authenticated" || current.isSubmitting) {
      return;
    }
    set({ isSubmitting: true, submittingAction: "unlinkIdentity", error: null });
    try {
      const result = await window.suyanApi.accountUnlinkIdentity(provider);
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthConfirmation: result.data.pendingOAuthConfirmation ?? null,
        oauthPurpose: result.data.pendingOAuthConfirmation?.purpose ?? null,
        error: result.data.error ?? null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  logout: async () => {
    const requestGeneration = identityGeneration;
    if (get().isSubmitting) return;
    clearOAuthExpiryTimer();
    set({
      isSubmitting: true, submittingAction: "logout",
      error: null,
      oauthPendingProvider: null,
      oauthExpiresAt: null,
      oauthDevice: null,
      oauthPurpose: null,
      oauthConfirmation: null,
    });
    try {
      const result = await window.suyanApi.accountLogout();
      if (requestGeneration !== identityGeneration) return;
      if (!result.ok) {
        set({ error: result.error });
        return;
      }
      if (!acceptStatus(result.data)) return;
      set({
        status: result.data.status,
        user: result.data.user,
        provider: result.data.provider,
        loginProvider: result.data.loginProvider ?? null,
        lastLoginMethod: result.data.lastLoginMethod ?? null,
        oauthPendingProvider: null,
        oauthExpiresAt: null,
        oauthDevice: null,
        oauthPurpose: null,
        oauthConfirmation: null,
      });
    } catch (error) {
      if (requestGeneration !== identityGeneration) return;
      set({ error: extractError(error) });
    } finally {
      if (requestGeneration === identityGeneration) set({ isSubmitting: false, submittingAction: null });
    }
  },

  clearError: () => set({ error: null }),

    setDialogOpen: (open) => set({ dialogOpen: open }),
  };
});

/** 供组件直接订阅的便捷选择器。 */
export function useAccountStatus(): AccountStatus {
  return useAccountStore((state) => state.status);
}

export function useAccountUser(): AccountUser | null {
  return useAccountStore((state) => state.user);
}
