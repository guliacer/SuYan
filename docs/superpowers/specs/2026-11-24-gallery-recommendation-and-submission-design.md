# 画廊资源入口与效果图投稿设计

## 目标

将素言的“资源推荐”模块直接替换为 `https://guliacer.ggff.net/#/gallery` 画廊网页，并在提示词效果图详情页“分享”按钮左侧增加“投稿”按钮。投稿只提交当前效果图、当前编辑后的标题、正向提示词和负向提示词；登录态由素言现有账号中心提供，访问令牌只在 Electron 主进程内流转。

## 当前事实

- 素言渲染层只能看到公开账号状态，access token 由 `electron/main/account` 管理。
- 画廊当前网页会话使用 `sg_session` HTTP-only Cookie，现有 `/api/media/upload`、`/api/works` 和 `/api/works/:id/submit` 不能直接接收素言桌面端的 Bearer token。
- 画廊现有投稿资格由本地 `users.role` 控制，普通用户需要先申请 contributor 资格。
- 素言的 `GalleryWebView` 已经指向目标画廊，但 `LibraryView` 当前把 `promptSites` 分支放在会被隐藏的素材库容器中，导致入口无法稳定显示。

## 方案

### 画廊网页替换

保留现有 `GalleryWebView` 的 WebContentsView 生命周期、遮罩截图和刷新机制，只修正 `LibraryView` 的挂载层级，让 `promptSites` 独立占据主内容区。旧的 `PromptSiteRecommendations` 不再从资源入口渲染；侧边栏入口继续使用“资源推荐”，页面标题使用“素言画廊”。

### 桌面快捷登录

资源推荐页仅在素言公开账号状态为 `authenticated` 时显示“快捷登录画廊”按钮。点击后由主进程调用 `getCurrentGalleryAccessToken()`，使用当前 Gallery `WebContentsView` 所属 session 向 `POST /api/v1/desktop/auth/session` 发送一次 Bearer 请求。Gallery 服务验证 Guli Identity 不透明令牌、复用本地用户映射并签发 `sg_session` HttpOnly Cookie；响应为 JSON，不重定向。主进程收到 `{ ok: true, data: { loggedIn: true } }` 后，再单独加载已保存的 Gallery 页面，确保 Authorization 不会跟随跳转发送到页面资源。令牌不进入 renderer、页面脚本、URL、IPC 返回值或日志。

### 投稿调用链

新增主进程 Gallery 客户端和一个白名单 IPC：

```text
PromptDetailDialog
  → window.suyanApi.submitToGallery({ itemId, title, prompt, negativePrompt })
  → IPC gallery:submit
  → accountService 续期并取得当前 access token（只在主进程）
  → 读取当前素材真实文件路径和图片字节
  → POST https://guliacer.ggff.net/api/v1/desktop/submissions
       Authorization: Bearer <Guli Identity access token>
       multipart/form-data: image + title + prompt + negativePrompt
```

主进程在上传前用 Sharp 按文件内容识别图片格式和尺寸，不信任文件扩展名；视频、音频、缺失图片和无法解码的文件返回结构化错误。成功响应只向渲染层返回投稿编号和审核状态，不返回令牌或图片字节。

### 登录与资格

未登录时 IPC 直接返回 `GALLERY_AUTH_REQUIRED`，UI 显示“请先登录账号后投稿”。已登录但画廊返回 `GALLERY_CONTRIBUTOR_REQUIRED` 时，UI 显示投稿资格尚未开通，并提示用户在画廊申请资格。网络、超时、上传失败和服务响应格式错误分别映射为稳定的 UI 文案。

### 详情页交互

按钮放在“分享”左侧，使用 Send 图标和“投稿”文案。按钮提交时禁用，显示“投稿中…”，成功显示“已提交画廊审核”，失败显示结构化错误提示。投稿数据使用当前详情页的 `titleDraft`、`promptDraft` 和 `negativePromptDraft`，不使用打开详情时的旧值；不提交整组图片、不触发分享 ZIP。

## 画廊端待适配契约

画廊需要新增版本化桌面端接口：

```http
POST /api/v1/desktop/submissions
Authorization: Bearer <Guli Identity access token>
Content-Type: multipart/form-data

image=<one image file>
title=<1..120 chars>
prompt=<0..30000 chars>
negativePrompt=<0..15000 chars>
```

服务端使用 Guli Identity 的 access token 调用身份服务 `/v1/account/profile` 或 userinfo 校验身份，按稳定身份 UID 查找或创建 Gallery 本地用户，再检查 `contributor` / `admin` 角色。返回结构沿用 Gallery API：

```json
{
  "ok": true,
  "data": {
    "submissionId": "...",
    "status": "pending"
  }
}
```

未登录、身份失效、无投稿资格、图片无效和图床失败分别返回 `AUTH_REQUIRED`、`IDENTITY_TOKEN_INVALID`、`CONTRIBUTOR_REQUIRED`、`INVALID_UPLOAD` 和 `MEDIA_UPLOAD_FAILED`。该接口必须在服务端校验权限，不能只依赖桌面端按钮隐藏。

## 验收标准

1. 点击资源推荐后，目标画廊网页自动加载，旧推荐卡片不再出现。
2. 详情页“投稿”位于“分享”左侧；当前编辑中的标题、提示词和负向提示词被提交。
3. 未登录点击投稿不会上传图片，返回明确登录提示。
4. 已登录但没有 contributor 权限时不会创建草稿，返回明确资格提示。
5. 图片格式按内容识别，扩展名与真实格式不一致时仍能正确上传或明确报错。
6. token 不出现在 renderer、preload 类型、日志或 IPC 返回值中。
7. 渲染端和 Electron 端类型检查、相关 Vitest、Windows 快速打包均完成并记录实际结果。