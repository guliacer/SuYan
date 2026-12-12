# Windows 双版本打包

`pnpm package:win:editions` 生成当前版本的安装版与便携版两个 Windows 包，**两个包均不含可选依赖**。此模式由用户明确授权；默认 `package:win:release` 同样只生成这两个包。可选依赖（FFmpeg、本地 NSFW、Real-CUGAN、Real-ESRGAN、语音模型）由用户在软件内「依赖下载与安装」按需安装，或从发布页的百度网盘 / 夸克网盘地址下载离线组件包导入；发布说明必须写明这一获取方式。

双版本的构建和 `--collect` 模式均会在参数、现有交付目录和收集目录（如适用）校验成功后，自动执行 `pnpm cleanup:version-artifacts`。参数错误或同版本交付目录已存在时不会执行清理；仅导入打包脚本也不会触发清理。

清理仅处理固定白名单内的可再生 Playwright 会话、GIF 抽帧、旧测试截图和已确认未引用的旧图片。有效测试、辅助源码、Markdown、备份、README/文档图片、启动图库、用户数据和依赖下载缓存都会保留；包含素材库或模型的超分测试目录整体保留，不把整个 `output` 当作临时目录。图片引用判断覆盖普通路径、URL 编码和 Unicode 转义。清理前后都会检查保护内容和路径边界，遇到符号链接 / junction 或删除失败会中止交付。需要预览完整清单时可先执行：

```powershell
pnpm cleanup:version-artifacts -- --dry-run
```

无需准备签名组件目录，正式包不打包可选依赖：

```powershell
pnpm package:win:editions
```

输出固定位于 `release/素言-各个版本/素言-v版本/`，这个版本目录就是可直接上传到百度网盘或夸克网盘的完整文件夹。目录内直接放安装版与便携版两个 Windows 包，以及 `verification.json`、`版本说明.txt` 和 `SHA256SUMS.txt`；两个包均采用 `素言-v版本-安装版.exe` / `素言-v版本-便携版.zip` 命名。版本目录已存在时脚本会中止，不覆盖已有交付物；构建中间目录仍使用唯一目录，不触碰日常软件数据。

两个包只保留软件启动必需的运行组件（Electron、sharp/libvips、Rust Core、语音运行时），不含 `data/components` 下的可选依赖。其中 sharp/libvips 与语音运行时随应用内置属必需组件；FFmpeg、NSFW、两个超分引擎与语音模型属可选依赖，用户按 R16 在软件内自行安装或从网盘导入。AI 在线生成及账号登录仍需联网，安装包不包含在线生图模型或 API 额度。第三方必需组件保留许可文件，应用源码仍混淆并移除 source map。

交付前需解包 ZIP 与 NSIS 内部应用归档，检查无用户数据、无可选依赖目录及 asar 完整性。无数据描述的是发行包内容，覆盖安装仍保留用户原有 data/logs。

脚本自动完成上述归档验证并输出 `verification.json`。安装程序独有的 `resources/elevate.exe` 不要求出现在便携 ZIP 中，其他应用文件均逐一核对 SHA-256；ASAR 内部路径按 Windows 分隔符解析。

已完成构建但尚未汇总时，可执行 `pnpm package:win:editions --collect release-next/对应的构建目录` 重新验证并汇总两个包；该模式不会重建或覆盖已有包。
