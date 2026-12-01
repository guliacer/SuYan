# Release 文案

每个正式版本必须新增 `v<version>.md`，作为 GitHub Release 正文的唯一来源。

首次配置仓库时启用推送前检查：

```powershell
git config core.hooksPath .githooks
```

文案要求：

- 默认展示中文版本，包含版本标题、主要更新、下载说明和升级提醒。
- 顶部使用 `<details>` / `<summary>` 提供 `English description` 展开入口。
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

推送、创建标签 / Release 和四版本交付前，必须主动执行 `pnpm check:release-experience`，不等待用户提醒。它校验当版 `releaseExperience.json`、功能步骤、真实界面锚点与中英文文案，并运行渲染端 / Electron 类型检查；测试文件已按 2026-12-01 用户要求清理。下一版本缺少引导登记时会中止。`.githooks/pre-push`、`pnpm package:win:release` 和 `pnpm package:win:editions` 均自动执行完整质检；`--static` 仅供开发排查，不能用于替代发布质检。

新功能须同时登记到 `src/features/library/components/releaseExperience.json` 和本版 Release 正文的 `release-experience` 隐藏主题标记；修订引导写入 `updatedGuideIds`，不清空无变化的旧引导。中文 / English、升级后的首次欢迎、跳过 / 重看、真实控件定位、忽略当前版本后下一版再提醒都需实际检查，详见项目打包规则 R14。

更新只识别正式应用 Release；自动检查始终开启，用户只可忽略当前版本，后续版本继续提醒。创建公开 Release 前必须退出应用并备份软件目录下完整的 `data` 文件夹。
