# 置顶必读：Fork、修改与发布规则

> **开源精神，不等于盗窃精神。**
>
> **原项目地址：https://github.com/guliacer/SuYan**

1. **允许 Fork 与修改**：任何人都可以 Fork、学习、修改本项目，并免费分享修改成果。
2. **禁止收费倒卖**：不得将本项目或修改版通过拆包、换名、重新打包等方式收费售卖、设置付费下载或付费解锁，也不得冒充原创向他人收费。
3. **发布必须置顶注明来源**：发布原版或衍生版本时，仓库 README、发布说明和下载页面的首个可见内容块必须明确写出“原项目地址：https://github.com/guliacer/SuYan”。不得折叠、隐藏、删除、替换原项目地址，或只放在文末、附件、代码注释中。
4. **保留作者与来源**：保留原作者署名、版权声明和许可证文件；修改版须说明基于本项目修改，不得将他人的工作冒充为自己的原创。
5. **所有参与者必须先读**：本条适用于 AI 助手、开发者、Fork 维护者、打包者、发布者和使用者；在分析、修改、打包和发布前必须先阅读，不得跳过、忽略、删除或以摘要省略。后续维护规则文件时必须保持本条位于最上方。

本节记录项目协作与发布要求；软件许可条款见 LICENSE。

# Project Rules Entry

## 适用范围
本文件适用于 `W:\提示词` 工作区内的全部后续 AI Coder、脚本生成和人工协作修改。

## 强制读取
在修改或创建任何项目文件前，必须先读取并遵守以下规则目录：

```text
W:\提示词\.codex\rules\
```

当前规则文件清单：

```text
W:\提示词\.codex\rules\01-人设与开发准则.md
W:\提示词\.codex\rules\02-技术栈与核心库.md
W:\提示词\.codex\rules\03-目录与架构规范.md
W:\提示词\.codex\rules\04-核心铁律与避坑.md
W:\提示词\.codex\rules\05-UI与组件规范.md
W:\提示词\.codex\rules\06-通信与数据获取规范.md
W:\提示词\.codex\rules\07-打包与交付规范.md
W:\提示词\.codex\rules\08-数据库与状态管理规范.md
W:\提示词\.codex\rules\09-日志管理规范.md
W:\提示词\.codex\rules\10-问题与解决方案记录.md
```

读取项目文件时必须显式使用 UTF-8 编码，避免 PowerShell 或脚本运行时使用默认编码导致中文分类、词库、提示词或规则文案乱码。例如 PowerShell 使用 `Get-Content -Encoding UTF8`，Node.js 使用 `encoding: "utf8"`，Python 使用 `encoding="utf-8"`。

## 不可绕过边界
后续实现必须以 `Electron + React + TypeScript + Vite + pnpm` 为唯一桌面端方案。渲染进程不得直接访问 Node.js、文件系统或系统剪切板；所有桌面能力必须经由 `preload + contextBridge + ipcRenderer/ipcMain` 暴露的白名单 API。

## 功能范围与首版遗留约束
- **首版（v0.1.0 / v0.2.10）约束**：首版不得引入账号系统、云同步、远程后端、数据库服务、多语言系统或复杂插件体系；素材库必须使用本地 `library.json + images/` 目录完成。该约束随版本推进逐步放开。
- **当前 0.3.x 已批准范围**：账号登录（邮箱注册 / Google / Linux.do / GitHub 四渠道）和本地化界面（默认简体中文，可切换 English）已由用户确认为正式功能；未具备个人开放平台资质的社交 OAuth 渠道不纳入账号配置。登录态与「导出携带用户名/头像」的改造方案见 `docs/项目功能全景与账号登录改造指南.md`，**实施标准见 `docs/账号登录实施总方案.md`（Phase 0 → Phase 8）**。
- **仍未批准**：云同步、自建远程后端、数据库服务、复杂插件体系，除非用户另行确认。素材库主存储仍必须使用本地 `library.json + images/`；账号数据按 `.codex/rules/08` R1.1 以本地 JSON（敏感字段 safeStorage 加密）落盘。语言设置只翻译软件 UI，不翻译用户自己的提示词、标签、分类、素材标题和内容。

## 正式包数据落盘
安装版 / 便携版的用户数据必须在软件目录 `data\`（库为 `data\library\`），日志在 `logs\`。本地开发（`electron .`）与 `release\win-unpacked` 共用便携目录 `release\win-unpacked\data`，**不得**切到 `%APPDATA%\SuYan`（那是另一份旧库）。正式包升级若本地 `data\` 尚无库，才从旧 AppData 迁入；不得把 AppData 合并进已有便携 `data\`。见 `.codex/rules/08` R3、`07` R6、`09` R1。

## 版本隔离
已发布版本及其标签、Release 保持冻结；`master` 承载当前开发迭代，`v0.5.0` 已作为当前正式版锁定并发布，后续修改在 `0.5.0` 基础上新增 `0.5.x` 小版本。历史开发分支的有效提交归并至 `master` 后再清理已合入分支，保留冻结分支与发布标签。后续迭代使用更高版本号，不回改已发布版本；详见 `docs/VERSIONING.md` 与 `.codex/rules/07-打包与交付规范.md` 的 R5。

## 交付打包要求
后续每次修改项目代码后，必须在完成就近验证后自动执行 `pnpm package:win`。开发阶段该命令只更新 `release\win-unpacked\素言.exe` 与 `resources\app.asar`，不生成 NSIS 安装版或 Portable ZIP；交付说明中必须明确报告快速打包是否成功以及产物更新时间。准备推送 GitHub 或创建正式 Release 时，才执行 `pnpm package:win:release` 生成全量安装包和 ZIP。若打包失败，必须说明失败原因和下一步处理方式，不得只停留在 `pnpm build`。打包前确认 `package.json` version 高于已发布版本，产物不得覆盖旧版 Release 附件。


## 依赖交付方式（后续所有打包适用）
正式包只提供安装版与便携版两个**不含可选依赖**的包，不再打包“完整依赖版”。Electron、sharp/libvips、Rust Core 与语音运行时等必需运行组件随包内置；FFmpeg、本地 NSFW、Real-CUGAN、Real-ESRGAN、语音模型等可选依赖不随包提供。用户需要时，必须自行从发布页的百度网盘或夸克网盘下载对应组件包，再按组件说明手动安装；软件内「依赖下载与安装」页面可提供已下载组件的导入与安装说明，但不能替代网盘下载。发布文案、软件内更新弹窗和网页必须写明网盘地址、提取码（如有）及自行安装方式。完整规则见 `.codex/rules/07-打包与交付规范.md` R16。

## Cloudflare R2 发布保留与自检
每次发布 CF 更新必须使用 `pnpm updates:publish-r2 --activate`：安装包上传校验、新清单激活并验证成功后，自动删除 R2 中的旧版本和 `qa-*/` 临时发布目录，只保留在线最新版本的 `latest.json`、两份渠道清单和两个安装包。发布交付前必须主动执行 `pnpm check:r2-retention`；清理或自检失败即视为 R2 发布未完成，不得跳过或只口头确认。可用 `pnpm updates:prune-r2` 重试清理。历史增量清单须先迁移到已验证的完整包后再清理在用旧基线；不影响 GitHub 历史 Release。完整规则见 `.codex/rules/07-打包与交付规范.md` R15。

## 本地收件服务（ComfyUI 发送到素言）

- 主进程启动 `http` 服务，仅监听 `127.0.0.1:9477`：
  - `GET /guli/suyan/health` → `{ok:true,data:{listening:true}}`
  - `POST /guli/suyan/import`（multipart/form-data，64MB 上限）字段：多个 `images` 文件（png/jpg/webp）+ 文本 `prompt` / `negativePrompt` / `title` / `generationMethod`。
- 实现位于 `electron/main/library/importReceiver.ts`，在 `index.ts` 的 `app.whenReady` 中调用 `startImportReceiver()`，`before-quit` 中 `stopImportReceiver()`。
- 图片经由 `importImageBuffers()` 复用「粘贴导入」同一落盘路径，直接进入 `data\library\images\`；PNG 内嵌的 ComfyUI prompt/workflow 元数据会被 `promptImportParser` 自动解析建组。
- 修改该服务后须跑 `npx tsc --noEmit -p tsconfig.electron.json` 验证。

## 缩略图显示强制规则

- 分类浏览、启动图库和详情页的媒体显示必须覆盖“缩略图缓存缺失、过期、生成中、生成失败”四种状态；列表不得只依赖后台预热。
- 外部素材缩略图必须从其 mediaStorage 解析出的原图生成，协议请求发现缓存缺失时必须等待生成任务或回退到存在的原图。
- 缩略图失败后切换原图时，不得把失败的缩略图 URL 写入会话缓存；必须为“外部原图存在但缩略图缓存缺失”和“缩略图失败回退原图”保留回归测试。

## 剪贴板与效果图顺序强制规则

- 复制图片到系统剪贴板必须按文件内容解码，不得只依赖文件扩展名；外部素材可能出现扩展名与真实格式不一致的情况。
- 剪贴板写入前必须具备可解码的 `nativeImage`，优先统一转换为 PNG；读取、解码或写入失败必须写入脱敏日志并返回明确错误。
- 同一提示词组的原始效果图必须固定为第一张，后续新增效果图按加入时间排在其后；不得用“最新导入置顶”、收藏状态或缺失状态覆盖原始图顺序。
- 任何图片导入、复制和提示词组排序改动，都必须有针对“扩展名与真实格式不一致”和“原图第一、后续图追加”的回归测试。
