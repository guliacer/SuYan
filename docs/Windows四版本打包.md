# Windows 四版本打包

`pnpm package:win:editions` 同时生成当前版本的无数据 / 无依赖、无数据 / 完整依赖两种便携 ZIP 与安装 EXE。此模式由用户明确授权；默认 `package:win:release` 仍按需安装可选组件。

四版本的构建和 `--collect` 模式均会在参数、现有依赖目录、收集目录（如适用）及固定版本交付目录校验成功后，自动执行 `pnpm cleanup:version-artifacts`。参数错误或同版本交付目录已存在时不会执行清理；仅导入打包脚本也不会触发清理。

清理仅处理固定白名单内的可再生 Playwright 会话、GIF 抽帧、旧测试截图和已确认未引用的旧图片。有效测试、辅助源码、Markdown、备份、README/文档图片、启动图库、用户数据和依赖下载缓存都会保留；包含素材库或模型的超分测试目录整体保留，不把整个 `output` 当作临时目录。图片引用判断覆盖普通路径、URL 编码和 Unicode 转义。清理前后都会检查保护内容和路径边界，遇到符号链接 / junction 或删除失败会中止交付。需要预览完整清单时可先执行：

```powershell
pnpm cleanup:version-artifacts -- --dry-run
```

先准备公共依赖源目录：`6.0-suyan.1/`、`nsfw-1.0.0-signed/`、`asr-zipformer-14m-int8/` 均含 manifest.json、manifest.json.sig 和对应 ZIP；`upscale-cugan/models/` 含当前清单全部 11 个 ONNX 文件；`upscale-realesrgan/` 含官方 `realesrgan-ncnn-vulkan-20220424-windows.zip`。构建前逐一校验，漏项立即中止。

```powershell
$env:SUYAN_COMPONENT_RELEASE_DIR = '完整签名组件备份目录的绝对路径'
pnpm package:win:editions
```

输出固定位于 `release/素言-各个版本/素言-v版本/`，这个版本目录就是可直接上传到百度网盘或夸克网盘的完整文件夹。目录内直接放四个 Windows 包，以及 `verification.json`、`版本说明.txt` 和 `SHA256SUMS.txt`；四个包均采用 `素言-v版本-便携版或安装版-无依赖或完整依赖` 命名。版本目录已存在时脚本会中止，不覆盖已有交付物；构建中间目录仍使用唯一目录，不触碰日常软件数据。

FFmpeg、NSFW 和最小语音模型从已签名公共组件解压，校验签名、平台、版本、归档和逐文件哈希；两个超分按应用清单固定 SHA-256 从本地已下载源安装到全新 `data/components`，不读取整个日常 data 目录。Real-ESRGAN 仅保留执行程序、必需运行 DLL、全部模型配置及运行清单；演示图片、视频、README 和调试 DLL 一律不进入发行包。六类依赖均须通过成品运行检查，用户数据与非白名单组件混入时中止。

“无依赖”指无可选扩展组件，仍含启动必需的 Electron、sharp/libvips 和 Rust Core。“完整依赖”固定覆盖六类：FFmpeg、sharp/libvips、本地 NSFW（含 ONNX Runtime）、Real-CUGAN 全部 11 个模型、Real-ESRGAN 完整运行组件及全部 5 种模型配置、sherpa-onnx 运行时及最小 Zipformer 14M int8 语音模型。语音只预装 `zipformer-14m-int8`，大模型按需下载。此范围适用于后续每次打包，见 `.codex/rules/07` R16；不包含在线 AI 生图服务、个人 API 设置。第三方组件保留签名原始内容（包括许可文件），应用源码仍混淆并移除 source map。

交付前需解包 ZIP 与 NSIS 内部应用归档，检查组件清单和哈希、无用户数据及完整依赖离线推理。无数据描述的是发行包内容，覆盖安装仍保留用户原有 data/logs。

脚本自动完成上述归档验证并输出 `verification.json`。安装程序独有的 `resources/elevate.exe` 不要求出现在便携 ZIP 中，其他应用文件均逐一核对 SHA-256；ASAR 内部路径按 Windows 分隔符解析。

已完成两个版本构建但尚未汇总时，可执行 `pnpm package:win:editions --collect release-next/对应的editions目录` 重新验证并汇总四个包；该模式不会重建或覆盖已有包。
