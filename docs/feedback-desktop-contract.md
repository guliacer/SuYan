# 桌面端反馈与站内回复契约

> 状态：双方联调契约草案（桌面端与 `W:\提示词-网页展示` 共用）
> 基础地址：`https://suyan.guliacer.dpdns.org/api/feedback/v1`
> 网页地址：`https://suyan.guliacer.dpdns.org/feedback`
> 管理地址：`https://suyan.guliacer.dpdns.org/feedback/admin`
> 项目网站：`https://suyan.guliacer.dpdns.org`

## 1. 通用响应

所有接口返回以下两种结构之一：

```json
{ "ok": true, "data": {} }
```

```json
{ "ok": false, "error": { "code": "ERROR_CODE", "message": "可展示的错误说明" } }
```

桌面端只在主进程发起请求。渲染进程通过 preload 白名单 IPC 调用，不接触 access token 或匿名设备秘密。

## 2. 认证与匿名标识

- 已登录请求使用 `Authorization: Bearer <Guli access token>`。
- 服务器通过 `/v1/account/profile` 验证 Bearer；服务器返回 401 时桌面端不得自动降级为匿名请求，应把登录失效状态交给 UI 处理。
- 匿名请求使用 `X-Feedback-Device: <base64url secret>`。
- 设备秘密首次生成后由主进程持久化，长度不超过 32 字节的随机秘密编码为 base64url；不得传给 renderer，不得写入普通日志或 URL。
- 未携带 Bearer 时才使用匿名设备标识。账户更换或退出登录时，清除本地账户关联的反馈收件箱缓存与未读计数，但匿名设备标识可以继续保留用于匿名反馈和匿名收信。

## 3. 创建反馈草稿

### `POST /drafts`

请求头：

- `Content-Type: application/json`
- 已登录：`Authorization: Bearer <token>`
- 未登录：`X-Feedback-Device: <device-secret>`

请求体：

```json
{
  "appVersion": "0.5.1",
  "platform": "win32",
  "logs": {
    "fileName": "suyan-logs-2026-12-08.zip",
    "mimeType": "application/zip",
    "contentBase64": "<base64>"
  }
}
```

字段约束：

- `appVersion`、`platform` 为必填字符串。
- `logs` 可选；`mimeType` 只能是 `application/zip` 或 `text/plain`。
- 日志内容大小不超过 10 MiB（按解码后的内容计）。
- 反馈草稿只创建服务端草稿，不直接提交公开反馈。

成功返回：

```json
{
  "draftId": "draft_...",
  "feedbackUrl": "https://suyan.guliacer.dpdns.org/feedback#draft=<one-time-high-entropy-credential>",
  "expiresAt": "2026-12-09T12:00:00.000Z",
  "attachments": [
    {
      "id": "attachment_...",
      "fileName": "suyan-logs-2026-12-08.zip",
      "mimeType": "application/zip",
      "size": 12345,
      "kind": "log"
    }
  ]
}
```

- `feedbackUrl` 中的草稿凭据为 32 字节随机值编码成 43 字符 base64url，高熵、有效期 24 小时；它授权这条草稿最多提交一条反馈，不是一次 GET 即消耗。提交后网页仍可凭该链接查看这条反馈及管理员回复。
- 仅允许主进程使用 `shell.openExternal` 打开 `feedbackUrl`；不得通过 IPC 把草稿凭据暴露给 renderer，也不得把 access token 放进 URL。
- 桌面端反馈入口显示“前往网页反馈”。打开前由桌面端提示“可先登录，以便后续接收回复”，用户可以继续匿名。

## 4. 收件箱

### `GET /inbox?limit=50`

请求头与认证优先级同上：有 Bearer 时使用 Bearer；没有 Bearer 时使用 `X-Feedback-Device`。

成功返回：

```json
{
  "messages": [
    {
      "id": "message_...",
      "feedbackId": "feedback_...",
      "title": "问题反馈的标题",
      "body": "管理员回复正文",
      "createdAt": "2026-12-08T12:00:00.000Z",
      "readAt": null
    }
  ],
  "unreadCount": 1
}
```

约束：

- 服务端按 `createdAt` 倒序返回，最多返回请求的 `limit` 条。
- 消息仅表示管理员回复，不把普通系统通知混入此列表。
- 桌面端只在账户登录后、已有匿名设备标识时，或用户主动打开账户中心/收件箱时请求；后台轮询必须安静执行。
- 有未读消息时账户入口显示红点；不自动弹出窗口、不抢焦点。

### `POST /inbox/:id/read`

请求头与 `GET /inbox` 相同。

成功返回：

```json
{
  "message": {
    "id": "message_...",
    "feedbackId": "feedback_...",
    "title": "问题反馈的标题",
    "body": "管理员回复正文",
    "createdAt": "2026-12-08T12:00:00.000Z",
    "readAt": "2026-12-08T12:05:00.000Z"
  },
  "unreadCount": 0
}
```

阅读以接口成功返回为准；成功后更新本地缓存和红点计数。

## 5. 桌面端 UI 约定

- 模块统一命名为“信息反馈”，侧边栏、弹窗标题、设置入口和功能引导同步使用该名称。底部“取消 / 导出日志 / 去 GitHub 反馈 / 前往网页反馈”四个按钮使用同一行布局；弹窗宽度与按钮列宽随窗口调整。
- 信息反馈弹窗同时保留“去 GitHub 反馈”和“前往网页反馈”两个入口。GitHub 入口生成 ZIP、选中本地文件并打开 GitHub Issue；网页入口生成符合 `POST /drafts` 的日志附件，再打开网页反馈地址。
- 日志生成失败、网络失败或草稿创建失败时，保留当前弹窗并显示可重试错误，不打开半成品 URL。
- 反馈网页由网页端提供 GitHub Create issue 风格布局：标题、Markdown 编辑/预览、大正文、粘贴/拖入/点击上传图片；桌面自动日志作为已有附件显示。
- 桌面账户入口显示未读红点；用户打开后显示信件列表，点击信件打开阅读弹窗并调用 `POST /inbox/:id/read`。
- 账户更换或退出时必须清旧账户的消息列表和未读计数，避免跨账户串信。

## 6. 桌面端不实现的内容

- 不在桌面端实现反馈正文、标题和图片上传；这些由网页端完成。
- 不在 URL、日志、renderer 状态或普通持久化文件中保存 access token、refresh token、草稿一次性凭据或匿名设备秘密。
- 不因创建草稿时的 401 自动改用匿名身份。

## 桌面实现与验证记录

- 已实现主进程反馈客户端：匿名设备秘密使用 `crypto.randomBytes(32).toString("base64url")`，持久化在本机 `data/library/feedback-device.json`；打包环境优先使用 Electron `safeStorage` 加密，秘密不通过 IPC、renderer、URL 或日志暴露。
- `POST /drafts` 从主进程读取现有筛选 ZIP，校验不超过 10 MiB、编码后发送；只允许 `https://suyan.guliacer.dpdns.org/feedback#draft=<43 字符 base64url>`，再由主进程打开系统浏览器。上传失败或超限时保留信息反馈弹窗并提示重试。
- 已登录 Guli 账户使用主进程 Bearer；401 / token 失效不会转为匿名。未登录只发送匿名设备头。桌面不把 token 交给网页，因此网页自己的登录仍是独立会话。
- 收件箱按当前身份读取，窗口前台每分钟静默刷新、窗口聚焦时检查；账户身份变化立即清空 UI 消息和未读计数，过期请求通过身份世代校验丢弃。账户入口红点只提示，不自动弹窗；匿名设备有回复时同一账户入口可打开匿名信箱。
- “前往网页反馈”未登录时显示登录提示，提供“先去登录”及“继续匿名反馈”；网页自动带入 ZIP 附件，正文与截图由网页提交。GitHub 入口独立保留原有 Issue 反馈流程。
- 已实现 IPC 白名单、账户侧栏红点、账户中心/匿名信箱、回复列表及已读确认后的信件阅读弹窗。
- 2026-12-09 界面验收：侧边栏、标题、设置说明及功能引导统一为“信息反馈”；关于窗口和首次欢迎页的项目网址均移除末尾斜杠。实际组件经 Playwright 检查中英文、浅深主题、900 / 1024 / 1280 / 1366 / 1440 / 1920 / 2560 像素宽度共 28 组，四个操作按钮单排、文字完整且不越界；另通过 16 项筛选传递、登录提醒、匿名继续、加载禁用、网址和取消操作检查。
- `pnpm check:release-experience`（含 renderer / Electron 两端类型检查）、`pnpm check:release-notes`、`git diff --check` 均通过。未在仓库添加测试文件或依赖。
- 本地 `0.5.0` 快速包 `pnpm package:win` 成功：`release/win-unpacked/素言.exe` 更新时间为北京时间 2026-12-09 06:15:45，`resources/app.asar` 为 06:15:43。已读取成品归档确认包含新名称、两条反馈入口和单排网格布局，旧模块文案无残留；通过实际打包版窗口确认侧边栏、标题及四按钮同排显示，程序已启动。
- 本轮验证使用隔离的界面数据，公网桌面主进程真实草稿、账户切换与回复未读链路尚未在本轮复测；没有提交、推送或发布，本地快速包不代表公网下载已更新。

## 2026-12-09 官网根路径迁移

- 桌面官网继续使用 `https://suyan.guliacer.dpdns.org`（展示不带末尾斜杠）；中英文 README 与 GitHub About 已关联该地址，`package.json.homepage` 同步为官网。
- 反馈 API 基地址统一为 `https://suyan.guliacer.dpdns.org/api/feedback/v1`，草稿创建、日志上传、收件箱和已读请求全部沿用此基地址；网页及草稿白名单为 `/feedback`，管理页为 `/feedback/admin`。
- 继续由主进程直接打开服务器返回的 `feedbackUrl`，保留 `#draft=`；设备秘密、Bearer、24 小时草稿、10 MiB ZIP、登录提示、匿名反馈、账户红点和信件弹窗协议不变。附件由网页按服务器返回的记录读取，桌面没有独立硬编码的附件下载地址。
- 已扫描全部 Git 跟踪文件：旧官网反馈页与 API 前缀引用为零。更新源 `https://updates.guliacer.dpdns.org/suyan-updates`、画廊 `https://guliacer.ggff.net/` 均未变动。本地模型排查与关闭思考提示等已有功能保留。
- 验证：`pnpm check:release-experience`（含两端类型检查）、`pnpm check:release-notes`、`pnpm check:secrets`、`pnpm check:empty-shell`、`git diff --check` 已通过。项目外脚本调用编译后的主进程反馈模块，21 项隔离检查通过：新草稿与收信/已读路径、日志 ZIP 和筛选、匿名设备头、登录 Bearer、401 不降级、身份切换、草稿 fragment、相对链接及旧/外站/错误草稿地址拒绝。未添加仓库测试文件或依赖。
- 公网首次探测：新 `GET /api/feedback/v1/inbox?limit=50` 返回 HTTP 404，官网根路径部署尚在同步中；该次公网草稿创建未执行。桌面保持新路径，未回退到旧路径。打包后继续复测。

- 打包结果：`pnpm package:win:release` 成功（内含 `pnpm package:win` 快速包）。`release/win-unpacked/素言.exe` 更新时间为北京时间 2026-12-09 06:56:49，`resources/app.asar` 为 06:56:47；安装包 `release/素言-Setup-0.5.0.exe` 为 06:58:09，便携包 `release/素言-Portable-0.5.0.zip` 为 06:57:47。程序已自动重启。已从新 ASAR 读取确认新 API 与反馈页常量、版本 0.5.0，旧反馈前缀无残留。
- 成品解包：使用现有 `verifyReleaseEdition(..., "lite")` 对两个发行包验证，每个包 493 个文件与构建匹配，版本、无私人数据、ASAR 完整性均通过。正式数据目录打包前后均为 9400 个文件，无文件丢失、文件大小变化为零。此处为安装包与便携包两种常规发行包，未重建四种组件发行包。
- 公网最终探测（北京时间 2026-12-09 07:02:02）：主入口 `/` 仍返回 308 到旧目录，`/feedback` 与 `/api/feedback/v1/inbox?limit=50` 均返回 HTTP 404；中间一次请求曾返回 HTTP 530。公网新路径尚未完成切换；真实草稿创建、附件回读及公网回复收信链路未完成本轮验证。官网部署完成后可复测，桌面主动请求已经全部改用新地址。
- 解包验收副本在系统临时目录中，删除 `C:/Users/Admin/AppData/Local/Temp/suyan-root-migration-5p0Jgd/archive-check` 时被自动审批拒绝，理由为 `blocked by policy`；未绕过拦截。项目内旧 `release-next/prepush-verify-r4f3gj` 已确认不存在。源码改动准备合入本地 `master`，未推送或发布。
