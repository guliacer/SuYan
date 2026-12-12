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

# Release 文案

每个正式版本必须新增 `v<version>.md`，作为 GitHub Release 正文的唯一来源。

首次配置仓库时启用推送前检查：

```powershell
git config core.hooksPath .githooks
```

文案要求：

- 默认展示中文版本，包含版本标题、主要更新、下载说明和升级提醒。
- 从 v0.5.0 起，正文第一行固定为 `**原项目地址 / Original project:** https://github.com/guliacer/SuYan`；来源必须直接可见，不得放进折叠区。已发布的 v0.4.x 及更早正文保持原样。
- 原项目地址之后紧接 `<details>` / `<summary>`，提供 `English description` 展开入口。
- 英文版本必须包含 Highlights、Downloads 和 Upgrade notes，并与中文内容保持一致。
- 版本更新只保留用户可感知的主要功能和重要体验变化；图标、按钮位置、局部文案等零散调整统一概括为“部分页面优化”（英文为 “minor page refinements”），不逐项罗列。
- 不得把 JSON 数组、命令行转义字符或待补充占位符写入 Release 正文。

发布前检查：

```powershell
pnpm check:release-notes
```

启用 `.githooks/pre-push` 后，该检查会在每次 `git push` 时自动执行。

对应 GitHub Release 已创建后，再检查远程正文是否与本地文件一致：

```powershell
pnpm check:release-notes:remote
```

创建或更新 Release 时，使用当前版本文件作为 `--notes-file`，不要在 GitHub 页面单独维护另一份正文。

## 新版本引导与自动更新提醒质检

推送、创建标签 / Release 和双版本交付前，必须主动执行 `pnpm check:release-experience`，不等待用户提醒。它校验当版 `releaseExperience.json`、功能步骤、真实界面锚点与中英文文案，并运行渲染端 / Electron 类型检查；测试文件已按 2026-12-01 用户要求清理。下一版本缺少引导登记时会中止。`.githooks/pre-push`、`pnpm package:win:release` 和 `pnpm package:win:editions` 均自动执行完整质检；`--static` 仅供开发排查，不能用于替代发布质检。

新功能须同时登记到 `src/features/library/components/releaseExperience.json` 和本版 Release 正文的 `release-experience` 隐藏主题标记；修订引导写入 `updatedGuideIds`，不清空无变化的旧引导。中文 / English、升级后的首次欢迎、跳过 / 重看、真实控件定位、忽略当前版本后下一版再提醒都需实际检查，详见项目打包规则 R14。

更新只识别正式应用 Release；自动检查始终开启，用户只可忽略当前版本，后续版本继续提醒。创建公开 Release 前必须退出应用并备份软件目录下完整的 `data` 文件夹。

## 软件内历史列表

构建时按版本号倒序收录本目录中不高于当前版本的正式发布日志，最新版默认展开，旧版可独立展开；关于页和更新弹窗共用此列表，离线可读。只保留正式版本及当前待发布版，不保存中间实验版本的日志。历史正文保留原发布内容，界面按语言提取主要更新并隐藏下载、升级等说明。
