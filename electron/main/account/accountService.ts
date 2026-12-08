import type {
  AccountCenterSnapshot,
  AccountOperationError,
  AccountSubject,
  AccountExternalProviderId,
  AccountLoginProviderId,
  AccountLoginMethod,
  AccountOAuthProfileSelection,
  AccountOAuthPurpose,
  AccountOAuthConfirmation,
  AccountOAuthPrompt,
  AccountOAuthStartResult,
  AccountFile,
  AccountProviderId,
  AccountPublicStatus,
  AccountProfileSource,
  AccountProfileUpdateInput,
  AccountRegistrationResult,
  AccountSession,
  AccountTokenPayload,
  AccountUser,
  AuthorInfo,
  EmailLoginInput,
  EmailRegisterInput,
} from "../../../src/features/account/types/account";
import {
  ACCOUNT_ERROR_CODES,
  ACCOUNT_EXTERNAL_PROVIDER_IDS,
} from "../../../src/features/account/types/account";
import { AccountError, IgnoredOAuthCallbackError } from "./errors";
import { logger } from "../appLogger";
import { decryptAccountTokenPayload, encryptAccountTokenPayload } from "./accountCrypto";
import { createEmptyAccountFile, readAccountFile, writeAccountFile } from "./accountStore";
import { StaleTokenRefreshError, tokenManager } from "./tokenManager";
import {
  fetchCurrentUser,
  getAccountApiBaseUrl,
  loginAccount,
  logoutAccountSession,
  refreshAccountSession,
  registerAccount,
} from "./accountApiClient";
import {
  cancelLogin as oauthCancelLogin,
  handleCallback as oauthHandleCallback,
  startBrowserLink,
  startLogin as oauthStartLogin,
  startDeviceLogin,
} from "./oauth/oauthService";
import {
  GULI_IDENTITY_PROVIDER,
  isGuliIdentityConfigured,
  refreshGuliSession,
  fetchGuliAccountUser,
  readGuliLinkedAccount,
  linkGuliIdentity,
  unlinkGuliIdentity,
  revokeGuliSession,
  updateGuliAccountProfile,
  uploadGuliAccountAvatar,
  deleteGuliAccountAvatar,
  requestGuliBackupKey,
  fetchGuliAccountSecurity,
  fetchGuliAccountApplications,
  getGuliAccountSubject,
  isPermanentGuliFailure,
  validateGuliManageUrl,
} from "./oauth/guliIdentityClient";
import { isAccountErrorCode } from "./errors";
import { BrowserWindow, shell, type OpenDialogOptions } from "electron";
import { dialog } from "../app/fileDialogs";
import { ipcChannels } from "../../shared/ipcChannels";
import {
  cacheAccountAvatar,
  readAccountAvatarFile,
  readCachedAccountAvatar,
  removeAccountAvatar,
} from "./accountAvatarCache";

/**
 * AccountService（方案 §五 / §十一）：
 * UI → Account IPC → AccountService → Provider / API → AccountStore。
 *
 * Phase 2 范围：登录态保存、读取、退出、恢复 + 邮箱注册/登录骨架（后端未配置时
 * 抛 ACCOUNT_BACKEND_NOT_CONFIGURED，绝不伪造本地登录）。OAuth 渠道见 Phase 4/5。
 */
let currentUser: AccountUser | null = null;
let currentProvider: AccountProviderId | null = null;
let currentLoginProvider: AccountLoginProviderId | null = null;
let lastLoginMethod: AccountLoginMethod | null = null;
/** Invalidates background profile/token work when the active local session changes. */
let accountSessionVersion = 0;
/** Changes only on restoration, account replacement or logout, not token/profile updates. */
let accountIdentityVersion = 0;
let oauthCallbackVersion = 0;
let lastSessionError: AccountOperationError | null = null;
const ACCOUNT_CENTER_THROTTLE_MS = 30_000;
let accountCenterCache: { identityVersion: number; attemptedAt: number; snapshot: AccountCenterSnapshot; manageUrl: string | null } | null = null;
let accountCenterInFlight: { identityVersion: number; promise: Promise<AccountCenterSnapshot> } | null = null;
let accountCenterFailure: { identityVersion: number; attemptedAt: number; error: AccountOperationError } | null = null;
let localRefreshInFlight: { identityVersion: number; promise: Promise<void> } | null = null;
/** Keep a rotated credential in main-process memory until its encrypted write succeeds. */
let pendingTokenPersistence: { identityVersion: number; payload: AccountTokenPayload; user: AccountUser } | null = null;
let accountWriteQueue: Promise<void> = Promise.resolve();
let tokenRefreshTimer: ReturnType<typeof setTimeout> | null = null;
type PendingOAuthConfirmation = AccountOAuthConfirmation & {
  session: AccountSession;
  loginMethod: AccountLoginMethod;
  customAvatar?: { bytes: Uint8Array; contentType: string };
};
let pendingOAuthConfirmation: PendingOAuthConfirmation | null = null;
let oauthConfirmationTimer: ReturnType<typeof setTimeout> | null = null;
const OAUTH_CONFIRMATION_TTL_MS = 10 * 60 * 1000;

export function getAccountStatus(): AccountPublicStatus {
  const status = currentUser ? "authenticated" : "unauthenticated";
  return {
    identityVersion: accountIdentityVersion,
    ...(lastSessionError ? { error: lastSessionError } : {}),
    status,
    user: currentUser,
    provider: currentProvider,
    loginProvider: currentLoginProvider,
    lastLoginMethod,
    ...(pendingOAuthConfirmation
      ? { pendingOAuthConfirmation: toPublicOAuthConfirmation(pendingOAuthConfirmation) }
      : {}),
  };
}

export function getCurrentUser(): AccountUser | null {
  return currentUser;
}

/** Main-process-only guard shared by account requests and account-encrypted backups. */
export function captureAccountIdentity() {
  const uid = currentUser?.uid;
  const provider = currentProvider;
  const identityVersion = accountIdentityVersion;
  if (!uid) throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前未登录，请重新登录。");
  const isCurrent = () => identityVersion === accountIdentityVersion && currentUser?.uid === uid && currentProvider === provider;
  const assertCurrent = () => { if (!isCurrent()) throw new StaleTokenRefreshError(); };
  return { uid, identityVersion, isCurrent, assertCurrent };
}

type CurrentGuliCredential = {
  user: AccountUser;
  accessToken: string;
  subject: AccountSubject;
  guard: ReturnType<typeof captureAccountIdentity>;
};

async function withCurrentGuliAccount<T>(request: (credential: CurrentGuliCredential) => Promise<T>, guard = captureAccountIdentity()): Promise<T> {
  guard.assertCurrent();
  requireCurrentGuliAccount();
  try {
    if (tokenManager.isExpired() || localRefreshInFlight?.identityVersion === guard.identityVersion
        || pendingTokenPersistence?.identityVersion === guard.identityVersion) await refreshLocalSession();
    guard.assertCurrent();
    const user = requireCurrentGuliAccount();
    const payload = tokenManager.getPayload();
    if (!payload) throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前未登录，请重新登录。");
    const execute = () => {
      guard.assertCurrent();
      const activeUser = requireCurrentGuliAccount();
      const activePayload = tokenManager.getPayload();
      if (!activePayload) throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前未登录，请重新登录。");
      return request({ user: activeUser, accessToken: activePayload.accessToken, subject: getGuliAccountSubject(activeUser), guard });
    };
    let result: T;
    try {
      result = await request({ user, accessToken: payload.accessToken, subject: getGuliAccountSubject(user), guard });
    } catch (error) {
      guard.assertCurrent();
      if (!(error instanceof AccountError) || error.code !== ACCOUNT_ERROR_CODES.TOKEN_EXPIRED) throw error;
      // One resource 401 may mean an expired access token. Reuse a concurrent
      // rotation, and do not rotate again for a delayed response to an old token.
      if (tokenManager.getPayload()?.accessToken === payload.accessToken) {
        await refreshLocalSession(true);
      } else if (tokenManager.isExpired() || localRefreshInFlight?.identityVersion === guard.identityVersion
          || pendingTokenPersistence?.identityVersion === guard.identityVersion) {
        await refreshLocalSession();
      }
      guard.assertCurrent();
      result = await execute();
    }
    guard.assertCurrent();
    return result;
  } catch (error) {
    return failCurrentGuliRequest(error, guard);
  }
}

async function failCurrentGuliRequest(error: unknown, guard: ReturnType<typeof captureAccountIdentity>): Promise<never> {
  if (!guard.isCurrent()) {
    if (!currentUser && lastSessionError && accountIdentityVersion === guard.identityVersion + 1) {
      throw new AccountError(ACCOUNT_ERROR_CODES.REAUTHENTICATION_REQUIRED, lastSessionError.message);
    }
    throw new StaleTokenRefreshError();
  }
  if (isPermanentGuliFailure(error)) {
    const failure = { code: ACCOUNT_ERROR_CODES.REAUTHENTICATION_REQUIRED, message: "登录已失效，请重新登录。" };
    await clearLocalSession(failure);
    throw new AccountError(failure.code, failure.message);
  }
  throw error;
}

function publicAccountError(error: unknown): AccountOperationError {
  if (error instanceof AccountError) return { code: error.code, message: error.message };
  return { code: ACCOUNT_ERROR_CODES.NETWORK_ERROR, message: "账户状态暂时无法读取，请稍后重试。" };
}

/** Read-only requests are coalesced; focus does not rotate a still-valid refresh token. */
export function readAccountCenter(force = false): Promise<AccountCenterSnapshot> {
  const guard = captureAccountIdentity();
  requireCurrentGuliAccount();
  if (accountCenterInFlight?.identityVersion === guard.identityVersion) return accountCenterInFlight.promise;
  if (!force && accountCenterFailure?.identityVersion === guard.identityVersion
      && Date.now() - accountCenterFailure.attemptedAt < ACCOUNT_CENTER_THROTTLE_MS) {
    return Promise.reject(new AccountError(isAccountErrorCode(accountCenterFailure.error.code) ? accountCenterFailure.error.code : ACCOUNT_ERROR_CODES.NETWORK_ERROR, accountCenterFailure.error.message));
  }
  if (!force && accountCenterCache?.identityVersion === guard.identityVersion
      && Date.now() - accountCenterCache.attemptedAt < ACCOUNT_CENTER_THROTTLE_MS) return Promise.resolve(accountCenterCache.snapshot);
  const promise = withCurrentGuliAccount(async ({ user, accessToken, subject }) => {
    const [securityResult, applicationsResult, profileResult] = await Promise.allSettled([
      fetchGuliAccountSecurity(accessToken, subject), fetchGuliAccountApplications(accessToken),
      fetchGuliAccountUser(accessToken, user, guard.assertCurrent),
    ]);
    guard.assertCurrent();
    for (const result of [securityResult, applicationsResult, profileResult]) {
      if (result.status === "rejected" && isPermanentGuliFailure(result.reason)) throw result.reason;
    }
    const security = securityResult.status === "fulfilled" ? securityResult.value : null;
    const snapshot: AccountCenterSnapshot = {
      identity: subject, userUid: user.uid, identityVersion: guard.identityVersion, checkedAt: new Date().toISOString(),
      security: security ? { email: security.email, emailVerified: security.emailVerified, passwordSet: security.passwordSet,
        displayName: security.displayName, loginMethods: security.loginMethods, availableProviders: security.availableProviders } : null,
      applications: applicationsResult.status === "fulfilled" ? applicationsResult.value : null,
      securityError: securityResult.status === "rejected" ? publicAccountError(securityResult.reason) : null,
      applicationsError: applicationsResult.status === "rejected" ? publicAccountError(applicationsResult.reason) : null,
      profileError: profileResult.status === "rejected" ? publicAccountError(profileResult.reason) : null,
    };
    const profile = profileResult.status === "fulfilled" ? profileResult.value : user;
    if (profile.uid !== user.uid) throw new AccountError(ACCOUNT_ERROR_CODES.TOKEN_INVALID, "账户资料与原登录身份不一致，请重新登录。");
    const updatedUser = security ? { ...profile, email: security.email ?? undefined,
      username: security.displayName || profile.username } : profile;
    if (JSON.stringify(updatedUser) !== JSON.stringify(currentUser)) {
      guard.assertCurrent();
      await persistCurrentUser(updatedUser, accountSessionVersion, guard.identityVersion);
    }
    guard.assertCurrent();
    accountCenterFailure = null;
    accountCenterCache = { identityVersion: guard.identityVersion, attemptedAt: Date.now(), snapshot, manageUrl: security?.manageUrl ?? null };
    return snapshot;
  }, guard).catch((error: unknown) => {
    if (guard.isCurrent()) accountCenterFailure = { identityVersion: guard.identityVersion, attemptedAt: Date.now(), error: publicAccountError(error) };
    throw error;
  }).finally(() => { if (accountCenterInFlight?.promise === promise) accountCenterInFlight = null; });
  accountCenterInFlight = { identityVersion: guard.identityVersion, promise };
  return promise;
}

export async function openAccountManagement(): Promise<{ opened: true; identityVersion: number }> {
  const guard = captureAccountIdentity();
  await readAccountCenter();
  guard.assertCurrent();
  const cached = accountCenterCache;
  if (cached?.identityVersion !== guard.identityVersion || !cached.manageUrl) {
    const failure = cached?.snapshot.securityError;
    throw new AccountError(isAccountErrorCode(failure?.code) ? failure.code : ACCOUNT_ERROR_CODES.MANAGEMENT_URL_INVALID,
      failure?.message ?? "请先刷新账户安全状态，再打开统一账户中心。");
  }
  const url = validateGuliManageUrl(cached.manageUrl);
  guard.assertCurrent();
  try { await shell.openExternal(url); } catch {
    guard.assertCurrent();
    throw new AccountError(ACCOUNT_ERROR_CODES.PROVIDER_UNAVAILABLE, "系统浏览器未能打开，请稍后重试。");
  }
  guard.assertCurrent();
  // Allow one immediate read on the next focus/visibility event, then resume normal throttling.
  cached.attemptedAt = 0;
  return { opened: true, identityVersion: guard.identityVersion };
}

/** Main-process-only Gallery credential. Never expose this through preload/IPC. */
export async function getCurrentGalleryAccessToken(): Promise<{
  accessToken: string;
  userUid: string;
  isCurrent: () => boolean;
}> {
  const guard = captureAccountIdentity();
  const expectedUid = requireCurrentGuliAccount().uid;
  if (tokenManager.isExpired() || localRefreshInFlight?.identityVersion === accountIdentityVersion
      || pendingTokenPersistence?.identityVersion === accountIdentityVersion) await refreshLocalSession();
  guard.assertCurrent();
  const payload = tokenManager.getPayload();
  if (currentUser?.uid !== expectedUid || currentProvider !== GULI_IDENTITY_PROVIDER || !payload || tokenManager.isExpired()) {
    throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "请先登录账号后投稿。");
  }
  const version = accountSessionVersion;
  const accessToken = payload.accessToken;
  return {
    accessToken,
    userUid: expectedUid,
    isCurrent: () => currentUser?.uid === expectedUid
      && currentProvider === GULI_IDENTITY_PROVIDER
      && accountSessionVersion === version
      && tokenManager.getPayload()?.accessToken === accessToken
      && !tokenManager.isExpired(),
  };
}

/** 导出系统统一消费的作者信息（方案 §十六）：未登录返回 null。 */
export function getAuthorInfo(): AuthorInfo | null {
  if (!currentUser) {
    return null;
  }
  return {
    uid: currentUser.uid,
    username: currentUser.username,
    ...(currentUser.avatarUrl ? { avatarUrl: currentUser.avatarUrl } : {}),
  };
}

export async function getAccountBackupKey(expectedUid: string, keyId?: string) {
  const guard = captureAccountIdentity();
  if (guard.uid !== expectedUid) throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "此备份仅允许导出时的同一账户导入，请切换账户。");
  let material: Awaited<ReturnType<typeof requestGuliBackupKey>> | null = null;
  try {
    return await withCurrentGuliAccount(async ({ accessToken }) => {
      material = await requestGuliBackupKey(accessToken, keyId);
      guard.assertCurrent();
      if (material.uid !== expectedUid) throw new AccountError(ACCOUNT_ERROR_CODES.TOKEN_INVALID, "账户身份与备份所有者不一致，请重新登录。");
      return material;
    }, guard);
  } catch (error) {
    (material as Awaited<ReturnType<typeof requestGuliBackupKey>> | null)?.key.fill(0);
    throw error;
  }
}

/** 应用启动时恢复登录态（方案 §十一）：读取 account.json → 解密 token → 必要时刷新。 */
export async function initializeAccount(): Promise<AccountPublicStatus> {
  const restoreVersion = accountIdentityVersion;
  const file = await readAccountFile();
  if (restoreVersion !== accountIdentityVersion) throw new StaleTokenRefreshError();
  lastLoginMethod = file?.lastLoginMethod
    ?? (file?.user ? file.loginProvider ?? (file.provider === "email" ? "email" : null) : null);

  if (!file || !file.user) {
    return getAccountStatus();
  }

  const payload = file.tokenEncrypted ? decryptAccountTokenPayload(file.tokenEncrypted) : null;

  if (!payload) {
    logger.warn("account", "session:restore-token-invalid", { uid: file.user.uid });
    await clearLocalSession();
    return getAccountStatus();
  }

  tokenManager.setPayload(payload);
  currentUser = file.user;
  currentProvider = file.provider;
  currentLoginProvider = file.loginProvider ?? null;
  accountSessionVersion += 1;
  accountIdentityVersion += 1;
  logger.info("account", "session:restored", { uid: file.user.uid, provider: file.provider });

  if (tokenManager.isExpired()) {
    // 已过期：这里直接刷新一次，成功后由 persistSession 排定下一次续期。
    // 不能在此之前排定定时器：refresh token 是轮换的，重复刷新会用到已作废的旧值。
    try {
      await refreshLocalSession();
    } catch (error) {
      // Network outages preserve the encrypted session; retry only transient failures with bounded backoff.
      const retainedPayload = tokenManager.getPayload();
      if (currentUser && retainedPayload && isRetryableAutomaticRefresh(error)) {
        scheduleTokenRefresh(retainedPayload.expiresAt, 1);
      }
    }
    return getAccountStatus();
  }

  scheduleTokenRefresh(payload.expiresAt);

  if (currentProvider !== GULI_IDENTITY_PROVIDER && getAccountApiBaseUrl()) {
    // 有配置统一账号中心时，用 /auth/me 校验服务端会话并获取最新资料。
    // 网络暂时不可用不应阻塞本地素材库；只有明确的 token 失效才进入 refresh。
    try {
      const guard = captureAccountIdentity();
      const remoteUser = await fetchCurrentUser(payload.accessToken);
      guard.assertCurrent();
      if (remoteUser.uid !== guard.uid) throw new StaleTokenRefreshError();
      currentUser = remoteUser;
      const version = accountSessionVersion;
      await enqueueAccountWrite(async () => {
        if (version !== accountSessionVersion) {
          return;
        }
        await writeAccountFile({
          ...file,
          lastLoginMethod,
          user: remoteUser,
          updatedAt: new Date().toISOString(),
        });
        broadcastAccountStatus();
      });
    } catch (error) {
      if (isTokenValidationFailure(error)) {
        try {
          await refreshLocalSession();
        } catch {
          // refreshLocalSession 失败时已清除本地登录态。
        }
      } else {
        logger.warn("account", "session:me-unavailable", {
          code: error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : undefined,
        });
      }
    }
  }

  if (currentProvider === GULI_IDENTITY_PROVIDER) {
    // 资料接口属于增强同步，不能阻塞本地素材库启动；完成后会推送最新昵称/头像。
    void refreshCurrentUserProfile().catch((error) => {
      logger.warn("account", "profile:restore-unavailable", {
        code: error instanceof Error && "code" in error
          ? String((error as { code?: unknown }).code)
          : undefined,
      });
    });
  }

  return getAccountStatus();
}

export async function loginWithEmail(input: unknown): Promise<AccountPublicStatus> {
  const normalized = normalizeEmailLogin(input);

  // 统一身份服务没有密码端点：邮箱+密码表单由浏览器里的授权页承载（同一套表单
  // 外加第三方按钮）。这里改为启动 PKCE 授权流，而不是去请求不存在的 legacy
  // /auth/login。会话在 suyan://oauth/callback 回调里落盘并广播。
  if (!process.env.SUYAN_ACCOUNT_API_URL?.trim() && isGuliIdentityConfigured()) {
    await oauthStartLogin("email", {
      emailHint: normalized.email,
    });
    logger.info("account", "login-delegated-to-identity", { provider: "email" });
    return getAccountStatus();
  }

  const identityVersion = accountIdentityVersion;
  const session = await loginAccount(normalized);
  await persistSession(session, "email", "email", { successfulLoginMethod: "email", expectedIdentityVersion: identityVersion });
  logger.info("account", "login-succeeded", { uid: session.user.uid, provider: "email" });
  return getAccountStatus();
}

export async function registerWithEmail(
  input: unknown,
): Promise<AccountPublicStatus | AccountRegistrationResult> {
  const normalized = normalizeEmailRegister(input);

  if (normalized.confirmPassword !== undefined && normalized.confirmPassword !== normalized.password) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "两次输入的密码不一致。");
  }

  const identityVersion = accountIdentityVersion;
  const result = await registerAccount(normalized);
  if (identityVersion !== accountIdentityVersion) throw new StaleTokenRefreshError();
  if ("verificationRequired" in result) {
    logger.info("account", "registration-pending-email-verification", { provider: "email" });
    return result;
  }

  await persistSession(result, "email", "email", { successfulLoginMethod: "email", expectedIdentityVersion: identityVersion });
  logger.info("account", "register-succeeded", { uid: result.user.uid, provider: "email" });
  return getAccountStatus();
}

/** 用户主动退出：清除 token 与本地会话（方案 §二十五），幂等。 */
export async function logoutAccount(): Promise<AccountPublicStatus> {
  oauthCallbackVersion += 1;
  oauthCancelLogin();
  const wasLoggedIn = currentUser !== null;
  const payload = tokenManager.getPayload();
  const provider = currentProvider;
  // Invalidate local async work immediately. Remote revocation of A must never clear a later B session.
  await clearLocalSession();
  if (wasLoggedIn && payload) {
    try {
      if (provider === GULI_IDENTITY_PROVIDER) await revokeGuliSession(payload.refreshToken);
      else if (getAccountApiBaseUrl()) await logoutAccountSession(payload.accessToken, payload.refreshToken);
    } catch (error) {
      logger.warn("account", "logout:remote-revoke-failed", {
        code: error instanceof Error && "code" in error ? String(error.code) : undefined,
      });
    }
    logger.info("account", "logout", { reason: "user-initiated" });
  }
  return getAccountStatus();
}

/** 手动刷新（AccountRefresh IPC）：未登录报 ACCOUNT_NOT_LOGGED_IN；刷新失败清除登录态。 */
export async function refreshAccountSessionForced(): Promise<AccountPublicStatus> {
  const guard = captureAccountIdentity();
  if (currentProvider === GULI_IDENTITY_PROVIDER) {
    await readAccountCenter(true);
  } else {
    await refreshLocalSession();
    guard.assertCurrent();
    await refreshCurrentUserProfile();
  }
  guard.assertCurrent();
  return getAccountStatus();
}

export async function updateCurrentAccountProfile(input: AccountProfileUpdateInput): Promise<AccountPublicStatus> {
  const displayName = normalizeProfileDisplayName(input?.displayName);
  await withCurrentGuliAccount(async ({ user, accessToken, guard }) => {
    const updated = await updateGuliAccountProfile(accessToken, displayName);
    guard.assertCurrent();
    if (updated.uid !== user.uid) throw new AccountError(ACCOUNT_ERROR_CODES.TOKEN_INVALID, "账户资料与原登录身份不一致，请重新登录。");
    const refreshed = await fetchGuliAccountUser(accessToken, { ...updated, identities: updated.identities ?? user.identities }, guard.assertCurrent);
    guard.assertCurrent();
    await persistCurrentUser(refreshed, accountSessionVersion, guard.identityVersion);
  });
  accountCenterCache = null;
  return getAccountStatus();
}

export async function chooseCurrentAccountAvatar(): Promise<AccountPublicStatus | null> {
  const guard = captureAccountIdentity();
  requireCurrentGuliAccount();
  const selected = await chooseAvatarFile();
  guard.assertCurrent();
  if (!selected) return null;
  await withCurrentGuliAccount(async ({ user, accessToken }) => {
    await uploadGuliAccountAvatar(accessToken, selected.bytes, selected.contentType);
    guard.assertCurrent();
    const cachedUrl = await cacheAccountAvatar(user.uid, selected.bytes, selected.contentType);
    guard.assertCurrent();
    if (!cachedUrl) throw new AccountError(ACCOUNT_ERROR_CODES.NETWORK_ERROR, "头像已上传，但本地头像缓存失败，请重试。");
    await persistCurrentUser({ ...currentUser!, avatarUrl: cachedUrl }, accountSessionVersion, guard.identityVersion);
  }, guard);
  return getAccountStatus();
}

export async function removeCurrentAccountAvatar(): Promise<AccountPublicStatus> {
  await withCurrentGuliAccount(async ({ user, accessToken, guard }) => {
    await deleteGuliAccountAvatar(accessToken);
    guard.assertCurrent();
    await removeAccountAvatar(user.uid);
    guard.assertCurrent();
    const updated = await fetchGuliAccountUser(accessToken, user, guard.assertCurrent);
    guard.assertCurrent();
    await persistCurrentUser(updated, accountSessionVersion, guard.identityVersion);
  });
  return getAccountStatus();
}

/** 在 OAuth 待确认阶段选择自定义头像；图片只留在主进程内存，不提前写入账户。 */
export async function choosePendingOAuthAvatar(): Promise<{
  selected: boolean;
  previewUrl?: string;
}> {
  const pending = pendingOAuthConfirmation;
  if (!pending) {
    throw new AccountError(ACCOUNT_ERROR_CODES.OAUTH_STATE_INVALID, "没有待确认的登录请求。");
  }
  const identityVersion = accountIdentityVersion;
  const selected = await chooseAvatarFile();
  if (pending !== pendingOAuthConfirmation || identityVersion !== accountIdentityVersion) throw new StaleTokenRefreshError();
  if (!selected) {
    return { selected: false };
  }
  pending.customAvatar = selected;
  return {
    selected: true,
    previewUrl: `data:${selected.contentType};base64,${Buffer.from(selected.bytes).toString("base64")}`,
  };
}

/** OAuth 渠道入口（方案 §六/§七/§八）：PKCE + state + 系统默认浏览器授权页。 */
export async function startOAuthLogin(
  input: unknown,
): Promise<AccountOAuthStartResult> {
  const normalized = normalizeOAuthStartInput(input);
  if (pendingOAuthConfirmation) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.OAUTH_IN_PROGRESS,
      "已有一个登录待确认，请先确认或取消当前登录。",
    );
  }
  if (normalized.mode === "device") {
    if (normalized.provider !== "email") throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "请从设备验证码登录入口发起授权。");
    const version = accountIdentityVersion;
    const callbackVersion = oauthCallbackVersion;
    return startDeviceLogin((session, assertFlowCurrent) => {
      const assertCurrent = () => {
        if (version !== accountIdentityVersion || callbackVersion !== oauthCallbackVersion) throw new IgnoredOAuthCallbackError();
        assertFlowCurrent();
      };
      if (version !== accountIdentityVersion || callbackVersion !== oauthCallbackVersion) return;
      void completeOAuthLogin(session, GULI_IDENTITY_PROVIDER, session.loginProvider ?? "email", "device", assertCurrent)
        .catch((error: unknown) => {
          if (version === accountIdentityVersion && callbackVersion === oauthCallbackVersion
              && !(error instanceof IgnoredOAuthCallbackError) && !(error instanceof StaleTokenRefreshError)) broadcastAccountError(error);
        });
    }, (error) => { if (version === accountIdentityVersion && callbackVersion === oauthCallbackVersion) broadcastAccountStatus(error); });
  }
  return oauthStartLogin(
    normalized.provider,
    normalized.prompt || normalized.emailHint || normalized.screenHint
      ? {
          ...(normalized.prompt ? { prompt: normalized.prompt } : {}),
          ...(normalized.emailHint ? { emailHint: normalized.emailHint } : {}),
          ...(normalized.screenHint ? { screenHint: normalized.screenHint } : {}),
        }
      : undefined,
  );
}

/** 已登录用户发起的独立关联事务：成功后只更新当前用户的身份清单，不切换账号。 */
export async function startOAuthLink(
  input: unknown,
): Promise<{ started: true; expiresAt: number }> {
  if (!currentUser || currentProvider !== GULI_IDENTITY_PROVIDER) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.NOT_LOGGED_IN,
      "请先登录统一账号，再绑定其他登录方式。",
    );
  }

  const normalized = normalizeOAuthStartInput(input);
  if (normalized.mode === "device") throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "关联登录方式请使用浏览器授权。");
  if (!(ACCOUNT_EXTERNAL_PROVIDER_IDS as readonly string[]).includes(normalized.provider)) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.INPUT_INVALID,
      "只能绑定 Google、Linux.do 或 GitHub。",
    );
  }
  if (pendingOAuthConfirmation) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.OAUTH_IN_PROGRESS,
      "已有一个账号操作待确认，请先完成或取消当前操作。",
    );
  }

  const uid = currentUser.uid;
  const guard = captureAccountIdentity();
  const provider = normalized.provider as AccountExternalProviderId;
  if (currentUser.identities?.some((identity) => identity.provider === provider)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.ALREADY_LINKED, "该登录方式已经关联，请先刷新账户资料。");
  }
  return withCurrentGuliAccount(() => startBrowserLink(provider, uid,
    () => withCurrentGuliAccount(async ({ accessToken }) => accessToken, guard),
    async (user) => {
      guard.assertCurrent();
      if (user.uid !== uid) throw new AccountError(ACCOUNT_ERROR_CODES.TOKEN_INVALID, "绑定结果与原登录身份不一致，请重新登录。");
      // Binding was explicitly confirmed in the browser. Keep the existing profile.
      await persistCurrentUser({ ...requireCurrentGuliAccount(), identities: user.identities }, accountSessionVersion, guard.identityVersion);
      guard.assertCurrent();
      accountCenterCache = null;
      broadcastAccountStatus();
    },
    (error) => {
      void failCurrentGuliRequest(error, guard).catch((failure: unknown) => {
        if (guard.isCurrent()) broadcastAccountError(failure);
      });
    }, () => withCurrentGuliAccount(({ accessToken }) => readGuliLinkedAccount(accessToken), guard)), guard);


}

/** 解绑前由服务端再次校验当前身份；本地不会自行删除服务端身份关系。 */
export async function unlinkOAuthIdentity(
  provider: string,
): Promise<AccountPublicStatus> {
  if (!currentUser || !tokenManager.getPayload() || currentProvider !== GULI_IDENTITY_PROVIDER) {
    throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "请先登录统一账号。" );
  }
  if (!(ACCOUNT_EXTERNAL_PROVIDER_IDS as readonly string[]).includes(provider)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "不支持解绑该登录渠道。" );
  }

  const identities = currentUser.identities ?? [];
  if (!identities.some((identity) => identity.provider === provider)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "该登录方式尚未绑定。" );
  }
  if (identities.length <= 1) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.LINK_LAST_NOT_ALLOWED,
      "至少保留一种登录方式，不能解绑最后一个账号。",
    );
  }

  await withCurrentGuliAccount(async ({ user, accessToken, guard }) => {
    const updated = await unlinkGuliIdentity(accessToken, provider as AccountExternalProviderId);
    guard.assertCurrent();
    if (updated.uid !== user.uid) throw new AccountError(ACCOUNT_ERROR_CODES.TOKEN_INVALID, "账户资料与原登录身份不一致，请重新登录。");
    const refreshed = await fetchGuliAccountUser(accessToken, { ...updated, identities: updated.identities ?? identities }, guard.assertCurrent);
    await persistCurrentUser(refreshed, accountSessionVersion, guard.identityVersion);
  });
  accountCenterCache = null;
  return getAccountStatus();
}

export function normalizeOAuthStartInput(input: unknown): {
  provider: string;
  mode?: "browser" | "device";
  screenHint?: "signup";
  prompt?: AccountOAuthPrompt;
  emailHint?: string;
} {
  if (typeof input === "string") {
    return { provider: input };
  }

  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "登录参数不正确。");
  }

  const record = input as Record<string, unknown>;
  if (record.mode !== undefined && record.mode !== "browser" && record.mode !== "device") {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "登录模式不正确。");
  }
  if (typeof record.provider !== "string") {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "登录渠道不正确。");
  }

  if (
    record.prompt !== undefined &&
    record.prompt !== "consent" &&
    record.prompt !== "login" &&
    record.prompt !== "select_account"
  ) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "登录提示模式不正确。");
  }

  if (record.screenHint !== undefined && (record.screenHint !== "signup" || record.provider !== "email" || record.mode === "device")) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "注册入口参数不正确。");
  }

  const emailHint = typeof record.emailHint === "string" ? record.emailHint.trim() : "";
  if (record.emailHint !== undefined && (!emailHint || emailHint.length > 320)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "登录邮箱格式不正确。");
  }

  return {
    provider: record.provider,
    ...(record.mode ? { mode: record.mode } : {}),
    ...(record.screenHint === "signup" ? { screenHint: record.screenHint } : {}),
    ...(record.prompt ? { prompt: record.prompt } : {}),
    ...(emailHint ? { emailHint } : {}),
  };
}

/** 确认 OAuth 身份后才写入 account.json，并切换当前登录用户。 */
export async function confirmOAuthLogin(
  selection?: AccountOAuthProfileSelection,
): Promise<AccountPublicStatus> {
  const pending = pendingOAuthConfirmation;
  if (!pending) {
    throw new AccountError(ACCOUNT_ERROR_CODES.OAUTH_STATE_INVALID, "没有待确认的登录请求。");
  }
  if (pending.expiresAt <= Date.now()) {
    clearPendingOAuthConfirmation();
    const error = new AccountError(ACCOUNT_ERROR_CODES.OAUTH_EXPIRED, "登录确认已过期，请重新登录。");
    broadcastAccountStatus(error);
    throw error;
  }

  const identityVersion = accountIdentityVersion;
  const callbackVersion = oauthCallbackVersion;
  const assertPending = () => {
    if (identityVersion !== accountIdentityVersion || callbackVersion !== oauthCallbackVersion || pending !== pendingOAuthConfirmation) throw new StaleTokenRefreshError();
  };
  const normalizedSelection = normalizeOAuthProfileSelection(selection, pending);

  if (pending.purpose === "link") {
    await confirmOAuthLink(pending);
    assertPending();
    const linkedCurrent = requireCurrentGuliAccount();
    const payload = tokenManager.getPayload();
    if (!payload) {
      throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前登录账号已失效，请重新登录。 ");
    }
    const updatedUser = await applyOAuthProfileSelection(
      pending,
      normalizedSelection,
      payload.accessToken,
      linkedCurrent,
      linkedCurrent,
    );
    assertPending();
    await persistCurrentUser(updatedUser, accountSessionVersion, identityVersion);
    assertPending();
    clearPendingOAuthConfirmation();
    logger.info("account", "oauth-link-succeeded", {
      uid: currentUser?.uid,
      provider: pending.loginProvider,
    });
    broadcastAccountStatus();
    return getAccountStatus();
  }

  // 先完成持久化，成功后再清理待确认事务；写盘失败时仍可重试确认。
  const updatedUser = await applyOAuthProfileSelection(
    pending,
    normalizedSelection,
    pending.session.accessToken,
    pending.session.user,
    currentUser,
  );
  assertPending();
  await persistSession(
    { ...pending.session, user: updatedUser },
    pending.provider,
    pending.loginProvider,
    { broadcast: false, successfulLoginMethod: pending.loginMethod, expectedIdentityVersion: identityVersion },
  );
  clearPendingOAuthConfirmation();
  logger.info("account", "oauth-login-succeeded", {
    uid: pending.session.user.uid,
    provider: pending.loginProvider,
  });
  broadcastAccountStatus();
  return getAccountStatus();
}

/** 取消当前 OAuth 事务或放弃待确认身份。 */
export function cancelOAuthLogin(): { cancelled: boolean } {
  oauthCallbackVersion += 1;
  if (pendingOAuthConfirmation) {
    clearPendingOAuthConfirmation();
    logger.info("account", "oauth-confirmation-cancelled", { provider: GULI_IDENTITY_PROVIDER });
    broadcastAccountStatus();
    return { cancelled: true };
  }
  return oauthCancelLogin();
}

/** suyan:// 回调处理器：登录成功后直接落盘会话；账号关联保留现有确认流程。 */
export async function handleOAuthCallback(rawUrl: string): Promise<AccountPublicStatus> {
  const identityVersion = accountIdentityVersion;
  const callbackVersion = oauthCallbackVersion;
  const assertCallbackCurrent = () => {
    if (identityVersion !== accountIdentityVersion || callbackVersion !== oauthCallbackVersion) throw new IgnoredOAuthCallbackError();
  };
  let result: Awaited<ReturnType<typeof oauthHandleCallback>>;
  try { result = await oauthHandleCallback(rawUrl); } catch (error) {
    assertCallbackCurrent();
    throw error;
  }
  assertCallbackCurrent();
  const assertTransactionCurrent = () => { assertCallbackCurrent(); result.assertCurrent?.(); };
  const { session, provider, loginProvider, purpose, expectedUid } = result;
  if (purpose === "link") {
    if (!currentUser || !tokenManager.getPayload() || expectedUid !== currentUser.uid) {
      throw new AccountError(
        ACCOUNT_ERROR_CODES.NOT_LOGGED_IN,
        "当前登录账号已变化，无法继续绑定。",
      );
    }
    setPendingOAuthConfirmation(session, provider, loginProvider, purpose);
    broadcastAccountStatus();
    return getAccountStatus();
  }
  return completeOAuthLogin(session, provider, loginProvider, loginProvider, assertTransactionCurrent);
}

async function completeOAuthLogin(
  session: AccountSession,
  provider: AccountProviderId,
  loginProvider: AccountLoginProviderId,
  loginMethod: AccountLoginMethod = loginProvider,
  assertCurrent: () => void = () => undefined,
): Promise<AccountPublicStatus> {
  assertCurrent();
  await persistSession(session, provider, loginProvider, {
    broadcast: false,
    successfulLoginMethod: loginMethod,
    assertTransactionCurrent: assertCurrent,
  });
  clearPendingOAuthConfirmation();
  logger.info("account", "oauth-login-succeeded", {
    uid: session.user.uid,
    provider: loginProvider,
  });
  broadcastAccountStatus();
  return getAccountStatus();
}

async function confirmOAuthLink(pending: PendingOAuthConfirmation): Promise<void> {
  if (pending.loginProvider === "email") {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "请选择支持关联的登录方式。");
  }
  await withCurrentGuliAccount(async ({ user: current, accessToken, guard }) => {
    let updatedUser = current;
    if (pending.session.user.uid !== current.uid) {
      // Both credentials are checked by Identity before an identity is linked.
      updatedUser = await linkGuliIdentity(accessToken, pending.session.accessToken, pending.loginProvider as AccountExternalProviderId);
      guard.assertCurrent();
      if (updatedUser.uid !== current.uid) throw new AccountError(ACCOUNT_ERROR_CODES.TOKEN_INVALID, "绑定结果与原登录身份不一致，请重新登录。");
    }
    try {
      updatedUser = await fetchGuliAccountUser(accessToken, { ...updatedUser, identities: updatedUser.identities ?? current.identities }, guard.assertCurrent);
    } catch (error) {
      guard.assertCurrent();
      if (isPermanentGuliFailure(error)) throw error;
      // A successful binding remains usable while optional profile reads are unavailable.
    }
    guard.assertCurrent();
    await persistCurrentUser(updatedUser, accountSessionVersion, guard.identityVersion);
  });
}



function requireCurrentGuliAccount(): AccountUser {
  if (!currentUser || !tokenManager.getPayload() || currentProvider !== GULI_IDENTITY_PROVIDER) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.NOT_LOGGED_IN,
      "当前账号不支持资料编辑，请重新登录。",
    );
  }
  return currentUser;
}

async function chooseAvatarFile(): Promise<{ bytes: Uint8Array; contentType: string } | null> {
  const owner = BrowserWindow.getFocusedWindow() ?? undefined;
  const options: OpenDialogOptions = {
    title: "选择账户头像",
    properties: ["openFile"],
    filters: [{ name: "头像图片", extensions: ["png", "jpg", "jpeg", "webp"] }],
  };
  const result = owner
    ? await dialog.showOpenDialog(owner, options)
    : await dialog.showOpenDialog(options);
  if (result.canceled || result.filePaths.length === 0) {
    return null;
  }
  try {
    return await readAccountAvatarFile(result.filePaths[0]);
  } catch (error) {
    throw new AccountError(
      ACCOUNT_ERROR_CODES.INPUT_INVALID,
      error instanceof Error ? error.message.trim() : "头像文件不合法。",
    );
  }
}

function normalizeOAuthProfileSelection(
  input: unknown,
  pending: PendingOAuthConfirmation,
): AccountOAuthProfileSelection {
  const record = input && typeof input === "object" && !Array.isArray(input)
    ? input as Record<string, unknown>
    : {};
  const usernameSource = readProfileSource(record.usernameSource, "new");
  const avatarSource = readProfileSource(record.avatarSource, "new");
  const current = currentUser;

  if ((usernameSource === "current" || avatarSource === "current") && !current) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "当前账号资料不可用，请选择新登录资料。");
  }

  let customUsername: string | undefined;
  if (usernameSource === "custom") {
    const candidate = normalizeProfileDisplayName(record.customUsername);
    if (!candidate) {
      throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "请输入 1-64 个字符的自定义昵称。");
    }
    customUsername = candidate;
  }

  if (avatarSource === "custom" && !pending.customAvatar) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "请先选择自定义头像。");
  }

  return {
    usernameSource,
    avatarSource,
    ...(customUsername ? { customUsername } : {}),
  };
}

function readProfileSource(value: unknown, fallback: AccountProfileSource): AccountProfileSource {
  return value === "current" || value === "new" || value === "custom" ? value : fallback;
}

function normalizeProfileDisplayName(value: unknown): string | null {
  if (typeof value !== "string") {
    return null;
  }
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > 64 || /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/u.test(trimmed)) {
    return null;
  }
  return trimmed;
}

async function applyOAuthProfileSelection(
  pending: PendingOAuthConfirmation,
  selection: AccountOAuthProfileSelection,
  accessToken: string,
  targetUser: AccountUser,
  currentProfile: AccountUser | null,
): Promise<AccountUser> {
  const username = selection.usernameSource === "current"
    ? currentProfile!.username
    : selection.usernameSource === "custom"
      ? selection.customUsername!
      : pending.user.username;
  let updatedUser = targetUser;

  if (username !== targetUser.username) {
    const profileUser = await updateGuliAccountProfile(accessToken, username);
    updatedUser = {
      ...updatedUser,
      ...profileUser,
      username,
      identities: profileUser.identities ?? updatedUser.identities,
    };
  }

  const avatar = selection.avatarSource === "custom"
    ? pending.customAvatar!
    : await readCachedAccountAvatar(
        selection.avatarSource === "current" ? currentProfile!.uid : pending.user.uid,
      );
  if (avatar) {
    await uploadGuliAccountAvatar(accessToken, avatar.bytes, avatar.contentType);
  } else {
    await deleteGuliAccountAvatar(accessToken);
  }

  return fetchGuliAccountUser(accessToken, {
    ...updatedUser,
    username,
  });
}

async function refreshCurrentUserProfile(): Promise<void> {
  if (currentProvider === GULI_IDENTITY_PROVIDER) {
    await withCurrentGuliAccount(async ({ user, accessToken, guard }) => {
      const updated = await fetchGuliAccountUser(accessToken, user, guard.assertCurrent);
      guard.assertCurrent();
      await persistCurrentUser(updated, accountSessionVersion, guard.identityVersion);
    });
    return;
  }
  const guard = captureAccountIdentity();
  const payload = tokenManager.getPayload();
  if (!payload) throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前未登录。");
  if (getAccountApiBaseUrl()) {
    const updated = await fetchCurrentUser(payload.accessToken);
    guard.assertCurrent();
    await persistCurrentUser(updated, accountSessionVersion, guard.identityVersion);
  }
}

function refreshLocalSession(forceRefresh = false): Promise<void> {
  const identityVersion = accountIdentityVersion;
  if (localRefreshInFlight?.identityVersion === identityVersion) {
    return localRefreshInFlight.promise;
  }
  const promise = performLocalSessionRefresh(forceRefresh).finally(() => {
    if (localRefreshInFlight?.promise === promise) localRefreshInFlight = null;
  });
  localRefreshInFlight = { identityVersion, promise };
  return promise;
}

async function performLocalSessionRefresh(forceRefresh: boolean): Promise<void> {
  const identityVersion = accountIdentityVersion;
  // Finish existing profile writes before rotating; newer profile saves wait on this operation.
  await accountWriteQueue;
  if (identityVersion !== accountIdentityVersion) throw new StaleTokenRefreshError();
  const user = currentUser;
  const version = accountSessionVersion;
  if (!user) {
    throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前未登录。");
  }

  const retainedRotation = pendingTokenPersistence?.identityVersion === identityVersion ? pendingTokenPersistence : null;
  let refreshedUser = retainedRotation?.user ?? user;
  try {
    const refresher = async () => {
      const refreshToken = tokenManager.getPayload()?.refreshToken;
      if (!refreshToken) {
        throw new AccountError(ACCOUNT_ERROR_CODES.REFRESH_FAILED, "缺少刷新令牌，无法续期登录状态。");
      }

      if (currentProvider === GULI_IDENTITY_PROVIDER) {
        return refreshGuliSession(refreshToken, getGuliAccountSubject(user));
      }

      const session = await refreshAccountSession(refreshToken);
      refreshedUser = session.user;
      return { accessToken: session.accessToken, refreshToken: session.refreshToken, expiresAt: session.expiresAt };
    };
    const payload = retainedRotation?.payload ?? await (forceRefresh
      ? tokenManager.refreshNow(refresher)
      : tokenManager.refreshIfNeeded(refresher));

    if (
      identityVersion !== accountIdentityVersion || version !== accountSessionVersion ||
      currentUser?.uid !== user.uid
    ) {
      return;
    }
    const rotation = { identityVersion, payload, user: refreshedUser };
    pendingTokenPersistence = rotation;
    await persistSession(
      {
        user: refreshedUser,
        accessToken: payload.accessToken,
        refreshToken: payload.refreshToken,
        expiresAt: payload.expiresAt,
      },
      currentProvider ?? "email",
      currentLoginProvider,
    );
    if (pendingTokenPersistence === rotation) pendingTokenPersistence = null;
    logger.info("account", "session:refreshed", { uid: user.uid });
  } catch (error) {
    if (error instanceof StaleTokenRefreshError) {
      logger.info("account", "session:stale-refresh-ignored", {});
      throw error;
    }
    if (identityVersion !== accountIdentityVersion || currentUser?.uid !== user.uid) {
      logger.info("account", "session:stale-refresh-failure-ignored", {});
      throw error;
    }
    const code = error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : "";
    logger.warn("account", "session:refresh-failed", { code });
    // 只在真失效（invalid_grant / REFRESH_FAILED）时清除登录态；网络错误 / 服务暂时不可用
    // 时保留本地会话，让用户能继续使用素材库并在恢复后自动续期（R6 / P064）。
    if (isSessionInvalidated(code) && code !== "ACCOUNT_SESSION_CHANGED") {
      await clearLocalSession({ code: ACCOUNT_ERROR_CODES.REAUTHENTICATION_REQUIRED, message: "登录已失效，请重新登录。" });
    }
    throw error;
  }
}

function isSessionInvalidated(code: string): boolean {
  if (currentProvider === GULI_IDENTITY_PROVIDER) {
    // Guli refresh failures invalidate the session only for explicit invalid_grant/disabled-account errors.
    return code === ACCOUNT_ERROR_CODES.REFRESH_FAILED;
  }
  return (
    code === ACCOUNT_ERROR_CODES.REFRESH_FAILED ||
    code === ACCOUNT_ERROR_CODES.TOKEN_EXPIRED ||
    code === ACCOUNT_ERROR_CODES.INVALID_CREDENTIALS
  );
}

function isRetryableAutomaticRefresh(error: unknown): boolean {
  const code = error && typeof error === "object" && "code" in error
    ? String((error as { code?: unknown }).code ?? "")
    : "";
  return code === ACCOUNT_ERROR_CODES.NETWORK_ERROR
    || code === ACCOUNT_ERROR_CODES.OAUTH_SERVICE_UNAVAILABLE
    || (code === ACCOUNT_ERROR_CODES.STORAGE_ERROR && pendingTokenPersistence?.identityVersion === accountIdentityVersion);
}

async function persistSession(
  session: AccountSession,
  provider: AccountProviderId,
  loginProvider: AccountLoginProviderId | null = null,
  options: { broadcast?: boolean; requireWorkProfileRefresh?: boolean; successfulLoginMethod?: AccountLoginMethod; expectedIdentityVersion?: number; assertTransactionCurrent?: () => void } = {},
): Promise<void> {
  options.assertTransactionCurrent?.();
  const expectedIdentityVersion = options.expectedIdentityVersion ?? accountIdentityVersion;
  if (expectedIdentityVersion !== accountIdentityVersion) throw new StaleTokenRefreshError();
  accountSessionVersion += 1;
  const payload: AccountTokenPayload = {
    accessToken: session.accessToken,
    refreshToken: session.refreshToken,
    expiresAt: session.expiresAt,
  };

  const file: AccountFile = {
    schemaVersion: 1,
    user: session.user,
    provider,
    loginProvider,
    lastLoginMethod: options.successfulLoginMethod ?? lastLoginMethod,
    tokenEncrypted: encryptAccountTokenPayload(payload),
    updatedAt: new Date().toISOString(),
  };

  const writeVersion = accountSessionVersion;
  let committedIdentityVersion: number | null = null;
  const assertCommittedIdentity = () => {
    if (writeVersion !== accountSessionVersion || committedIdentityVersion !== accountIdentityVersion || currentUser?.uid !== session.user.uid) throw new StaleTokenRefreshError();
  };
  await enqueueAccountWrite(async () => {
    const assertWriteCurrent = () => {
      options.assertTransactionCurrent?.();
      if (writeVersion !== accountSessionVersion || expectedIdentityVersion !== accountIdentityVersion) throw new StaleTokenRefreshError();
    };
    assertWriteCurrent();
    const previousFile = await readAccountFile();
    assertWriteCurrent();
    let fileCommitted = false;
    try {
      await writeAccountFile(file, assertWriteCurrent);
      fileCommitted = true;
      assertWriteCurrent();
    } catch (error) {
      // Cancellation can arrive while the atomic rename is in the OS queue.
      // Restore the prior encrypted file while writes are still serialized;
      // a newer login then commits through the same queue after this task.
      if (fileCommitted) await writeAccountFile(previousFile ?? createEmptyAccountFile());
      throw error;
    }
    if (options.successfulLoginMethod || currentUser?.uid !== session.user.uid) {
      accountIdentityVersion += 1;
      accountCenterCache = null;
      accountCenterFailure = null;
      accountCenterInFlight = null;
      lastSessionError = null;
      pendingTokenPersistence = null;
    }
    tokenManager.setPayload(payload);
    if (pendingTokenPersistence?.payload.accessToken === payload.accessToken) pendingTokenPersistence = null;
    currentUser = session.user;
    currentProvider = provider;
    currentLoginProvider = loginProvider;
    lastLoginMethod = file.lastLoginMethod ?? null;
    committedIdentityVersion = accountIdentityVersion;
    scheduleTokenRefresh(payload.expiresAt);
    // Update only already-owned works. Never claim older anonymous materials.
    try {
      const { refreshOwnedWorkProfile } = await import("../library/workAttribution");
      assertCommittedIdentity();
      await refreshOwnedWorkProfile(session.user);
      assertCommittedIdentity();
    } catch {
      assertCommittedIdentity();
      logger.warn("account", "works:profile-refresh-failed", { code: "WORK_PROFILE_REFRESH_FAILED" });
      if (options.requireWorkProfileRefresh) {
        broadcastAccountStatus();
        throw new AccountError(ACCOUNT_ERROR_CODES.NETWORK_ERROR, "账户资料已保存，但本地作品头像更新失败。请检查数据目录可写后刷新账户资料。");
      }
    }
    assertCommittedIdentity();
    if (options.broadcast !== false) {
      broadcastAccountStatus();
    }
  });
  assertCommittedIdentity();
}

async function persistCurrentUser(
  user: AccountUser,
  expectedVersion = accountSessionVersion,
  expectedIdentityVersion = accountIdentityVersion,
): Promise<void> {
  if (expectedIdentityVersion !== accountIdentityVersion || user.uid !== currentUser?.uid) throw new StaleTokenRefreshError();
  if (currentProvider === GULI_IDENTITY_PROVIDER) getGuliAccountSubject(user);
  if (expectedVersion !== accountSessionVersion) {
    throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前登录账号已变化。");
  }
  const identityVersion = accountIdentityVersion;
  if (localRefreshInFlight?.identityVersion === identityVersion
      || pendingTokenPersistence?.identityVersion === identityVersion) {
    await refreshLocalSession();
    if (identityVersion !== accountIdentityVersion) {
      throw new StaleTokenRefreshError();
    }
    expectedVersion = accountSessionVersion;
  }
  const payload = tokenManager.getPayload();
  if (!currentProvider || !payload) {
    throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前未登录。");
  }
  if (expectedVersion !== accountSessionVersion) {
    throw new AccountError(ACCOUNT_ERROR_CODES.NOT_LOGGED_IN, "当前登录账号已变化。");
  }
  await persistSession(
    {
      user,
      accessToken: payload.accessToken,
      refreshToken: payload.refreshToken,
      expiresAt: payload.expiresAt,
    },
    currentProvider,
    currentLoginProvider,
    { requireWorkProfileRefresh: true, expectedIdentityVersion },
  );
}

async function clearLocalSession(error: AccountOperationError | null = null): Promise<void> {
  accountIdentityVersion += 1;
  accountCenterCache = null;
  accountCenterFailure = null;
  accountCenterInFlight = null;
  lastSessionError = error;
  pendingTokenPersistence = null;
  oauthCancelLogin();
  accountSessionVersion += 1;
  clearPendingOAuthConfirmation();
  tokenManager.clear();
  currentUser = null;
  currentProvider = null;
  currentLoginProvider = null;
  cancelTokenRefresh();
  broadcastAccountStatus(error ?? undefined);
  const clearVersion = accountSessionVersion;
  await enqueueAccountWrite(async () => {
    if (clearVersion !== accountSessionVersion) {
      return;
    }
    await writeAccountFile({ ...createEmptyAccountFile(), lastLoginMethod });
    if (clearVersion === accountSessionVersion) broadcastAccountStatus(error ?? undefined);
  });
}

function enqueueAccountWrite(task: () => Promise<void>): Promise<void> {
  const next = accountWriteQueue.then(task, task);
  accountWriteQueue = next.catch(() => undefined);
  return next;
}

function setPendingOAuthConfirmation(
  session: AccountSession,
  provider: AccountProviderId,
  loginProvider: AccountLoginProviderId,
  purpose: AccountOAuthPurpose,
  loginMethod: AccountLoginMethod = loginProvider,
): void {
  clearPendingOAuthConfirmation();
  const confirmation: PendingOAuthConfirmation = {
    session,
    loginMethod,
    user: session.user,
    provider,
    loginProvider,
    purpose,
    expiresAt: Date.now() + OAUTH_CONFIRMATION_TTL_MS,
  };
  pendingOAuthConfirmation = confirmation;
  oauthConfirmationTimer = setTimeout(() => {
    if (pendingOAuthConfirmation !== confirmation) {
      return;
    }
    pendingOAuthConfirmation = null;
    oauthConfirmationTimer = null;
    broadcastAccountStatus({
      code: ACCOUNT_ERROR_CODES.OAUTH_EXPIRED,
      message: "登录确认已过期，请重新登录。",
    });
  }, OAUTH_CONFIRMATION_TTL_MS);
  oauthConfirmationTimer.unref?.();
}

function clearPendingOAuthConfirmation(): void {
  if (oauthConfirmationTimer) {
    clearTimeout(oauthConfirmationTimer);
    oauthConfirmationTimer = null;
  }
  pendingOAuthConfirmation = null;
}

function toPublicOAuthConfirmation(
  pending: PendingOAuthConfirmation,
): AccountOAuthConfirmation {
  return {
    user: pending.user,
    provider: pending.provider,
    loginProvider: pending.loginProvider,
    purpose: pending.purpose,
    expiresAt: pending.expiresAt,
  };
}

/** 提前 2 分钟自动刷新 token，保证有效期内无需再次登录（方案 §十/§十一）。 */
const TOKEN_REFRESH_MARGIN_MS = 2 * 60 * 1000;
/**
 * 下限 30 秒：剩余寿命已经落在提前量之内时不能立即触发，否则新 token 若同样落在
 * 提前量内会形成热循环——而 refresh token 是轮换的，每转一圈都会烧掉一个。
 */
const TOKEN_REFRESH_MIN_DELAY_MS = 30 * 1000;
const TOKEN_REFRESH_RETRY_BASE_MS = 30 * 1000;
const TOKEN_REFRESH_RETRY_MAX_MS = 5 * 60 * 1000;

function scheduleTokenRefresh(expiresAt: number, retryAttempt = 0): void {
  cancelTokenRefresh();
  const retryDelay = retryAttempt > 0
    ? Math.min(TOKEN_REFRESH_RETRY_MAX_MS, TOKEN_REFRESH_RETRY_BASE_MS * 2 ** (retryAttempt - 1))
    : null;
  const delay = retryDelay ?? Math.max(
    TOKEN_REFRESH_MIN_DELAY_MS,
    expiresAt - Date.now() - TOKEN_REFRESH_MARGIN_MS,
  );
  const scheduledIdentityVersion = accountIdentityVersion;

  tokenRefreshTimer = setTimeout(() => {
    void (async () => {
      try {
        await refreshLocalSession(true);
      } catch (error) {
        logger.warn("account", "auto-refresh-failed", {
          code: error instanceof Error && "code" in error ? String((error as { code?: unknown }).code) : undefined,
        });
        if (scheduledIdentityVersion !== accountIdentityVersion) {
          return;
        }
        const retainedPayload = tokenManager.getPayload();
        if (currentUser && retainedPayload && isRetryableAutomaticRefresh(error)) {
          scheduleTokenRefresh(retainedPayload.expiresAt, retryAttempt + 1);
        }
      }
    })();
  }, delay);
  // 续期定时器不应拖住主进程退出。
  tokenRefreshTimer.unref?.();
}

function cancelTokenRefresh(): void {
  if (tokenRefreshTimer) {
    clearTimeout(tokenRefreshTimer);
    tokenRefreshTimer = null;
  }
}

function normalizeEmailLogin(input: unknown): EmailLoginInput {
  if (!input || typeof input !== "object" || Array.isArray(input)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "邮箱或密码格式不正确。");
  }

  const record = input as Record<string, unknown>;
  if (typeof record.email !== "string" || typeof record.password !== "string") {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "邮箱或密码格式不正确。");
  }

  const email = record.email.trim();
  const password = record.password;

  if (!isEmail(email)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "邮箱格式不正确。");
  }
  if (!isPassword(password)) {
    throw new AccountError(ACCOUNT_ERROR_CODES.INPUT_INVALID, "密码长度需为 12-128 位。");
  }

  return { email, password };
}

function normalizeEmailRegister(input: unknown): EmailRegisterInput {
  const login = normalizeEmailLogin(input);
  const record = (input as Record<string, unknown>) ?? {};
  const confirmPassword = typeof record.confirmPassword === "string" ? record.confirmPassword : undefined;

  return { email: login.email, password: login.password, confirmPassword };
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value) && value.length <= 254;
}

function isPassword(value: string): boolean {
  return value.length >= 12 && value.length <= 128;
}

function isTokenValidationFailure(error: unknown): boolean {
  if (!error || typeof error !== "object") {
    return false;
  }
  const code = "code" in error ? String((error as { code?: unknown }).code) : "";
  return code === ACCOUNT_ERROR_CODES.INVALID_CREDENTIALS || code === ACCOUNT_ERROR_CODES.TOKEN_EXPIRED;
}

/** 登录态变化后向所有窗口广播公开状态（登录/退出/OAuth/刷新失败清除）。 */
function broadcastAccountStatus(error?: { code: string; message: string }): void {
  const status = error ? { ...getAccountStatus(), error } : getAccountStatus();
  for (const window of BrowserWindow.getAllWindows()) {
    if (!window.isDestroyed()) {
      window.webContents.send(ipcChannels.accountStatusChanged, status);
    }
  }
}

/** OAuth 回调失败时也通知渲染层，让用户能直接看到可重试的结构化错误。 */
export function broadcastAccountError(error: unknown): void {
  if (error instanceof StaleTokenRefreshError) return;
  const record = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const code = isAccountErrorCode(record.code)
    ? record.code
    : ACCOUNT_ERROR_CODES.OAUTH_PROVIDER_ERROR;
  const message = typeof record.message === "string" && record.message
    ? record.message
    : "第三方授权失败，请稍后重试。";
  broadcastAccountStatus({ code, message });
}

/** 仅供测试：清空模块内存状态（不触碰磁盘）。 */
export function resetAccountServiceForTests(): void {
  accountIdentityVersion += 1;
  accountCenterCache = null;
  accountCenterFailure = null;
  accountCenterInFlight = null;
  localRefreshInFlight = null;
  pendingTokenPersistence = null;
  lastSessionError = null;
  cancelTokenRefresh();
  lastLoginMethod = null;
  tokenManager.clear();
  clearPendingOAuthConfirmation();
  currentUser = null;
  currentProvider = null;
  currentLoginProvider = null;
  accountSessionVersion += 1;
}
