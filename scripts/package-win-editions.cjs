// Build both clean editions in isolated directories; never promote release artifacts over user data.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");
const { releaseArtifactName, verifyReleaseComponentSources } = require("./release-editions.cjs");
const { verifyReleaseEdition } = require("./verify-release-editions.cjs");
const { generate: generateUpdateRelease } = require("./generate-update-release.cjs");
const { resolveUpdateBaseUrl } = require("./update-release-target.cjs");
const { retainCurrentRelease, removeBuildDirectory } = require("./release-retention.cjs");
const projectRoot = path.resolve(__dirname, "..");

async function fileHash(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

async function promoteDeliveryDirectory(source, destination) {
  let lastError;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (fs.existsSync(destination)) throw new Error("交付目录已存在，请勿覆盖已有发布产物。");
    if (!fs.existsSync(source)) throw new Error("交付暂存目录不存在，请先核对打包结果。");
    try {
      fs.renameSync(source, destination);
      return;
    } catch (error) {
      if (!["EPERM", "EBUSY", "EACCES"].includes(error.code) || fs.existsSync(destination) || !fs.existsSync(source)) throw error;
      lastError = error;
      if (attempt < 19) await new Promise((resolve) => setTimeout(resolve, 250));
    }
  }
  // Some Windows volumes deny directory renames even after all file handles close.
  // Copy into a newly created directory without replacing anything, and verify every file.
  if (fs.existsSync(destination) || !fs.existsSync(source)) throw lastError;
  fs.mkdirSync(destination);
  async function copyVerified(from, to) {
    for (const entry of fs.readdirSync(from, { withFileTypes: true })) {
      const sourceFile = path.join(from, entry.name);
      const targetFile = path.join(to, entry.name);
      if (entry.isSymbolicLink()) throw new Error("交付文件不能包含符号链接。");
      if (entry.isDirectory()) {
        fs.mkdirSync(targetFile);
        await copyVerified(sourceFile, targetFile);
      } else if (entry.isFile()) {
        fs.copyFileSync(sourceFile, targetFile, fs.constants.COPYFILE_EXCL);
        if (await fileHash(sourceFile) !== await fileHash(targetFile)) throw new Error("交付文件复制校验失败：" + entry.name);
      } else {
        throw new Error("未知交付文件类型：" + entry.name);
      }
    }
  }
  await copyVerified(source, destination);
  console.log("Directory rename unavailable; copied and verified final delivery.");
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length !== 0 && (args.length !== 2 || args[0] !== "--collect" || !args[1] || args[1].startsWith("--"))) {
    throw new Error("参数错误：仅支持无参数构建，或 --collect <release-next 内的已完成构建目录>。");
  }
  const collectDir = args.length === 2 ? path.resolve(args[1]) : null;
  if (process.platform !== "win32" || process.arch !== "x64") throw new Error("此脚本需要 Windows x64 构建环境。");
  const sourceDir = process.env.SUYAN_COMPONENT_RELEASE_DIR;
  if (!sourceDir || !fs.existsSync(sourceDir) || !fs.statSync(sourceDir).isDirectory()) {
    throw new Error("请通过 SUYAN_COMPONENT_RELEASE_DIR 指定签名组件备份目录。");
  }
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  const baseUrl = resolveUpdateBaseUrl();
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\..+/, "Z");
  // Collection must select a real completed-build directory, not a path or junction outside release-next.
  if (collectDir) {
    const relative = path.relative(projectRoot, collectDir).split(path.sep).join("/").toLowerCase();
    if (!relative.startsWith("release-next/")) throw new Error("仅允许收集 release-next 内的构建目录。");
    if (!fs.existsSync(collectDir) || !fs.statSync(collectDir).isDirectory()) throw new Error("待收集的构建目录不存在。");
    const realRelative = path.relative(fs.realpathSync(projectRoot), fs.realpathSync(collectDir)).split(path.sep).join("/").toLowerCase();
    if (!realRelative.startsWith("release-next/")) throw new Error("待收集目录不能通过符号链接或 junction 指向 release-next 之外。");
  }
  // Keep the fixed upload directory and the no-overwrite gate before any cleanup or new build work.
  const deliveryRoot = path.join(projectRoot, "release", "素言-各个版本");
  const deliveryDir = path.join(deliveryRoot, "素言-v" + pkg.version);
  if (fs.existsSync(deliveryDir)) throw new Error("交付目录已存在，请勿覆盖已有发布产物。");
  // Fail on any missing group or model before cleanup and the first package build.
  verifyReleaseComponentSources(projectRoot, path.resolve(sourceDir));
  // Experience QA must pass before cleanup or creation of any release artifact.
  const experienceResult = spawnSync(process.execPath, [path.join(__dirname, "check-release-experience.cjs")], {
    cwd: projectRoot, stdio: "inherit", windowsHide: true,
  });
  if (experienceResult.error || experienceResult.status !== 0) {
    throw experienceResult.error || new Error("版本交付前体验质检失败：" + experienceResult.status);
  }
  // Both build and --collect run cleanup only after all input and delivery gates have passed.
  const cleanupResult = spawnSync(process.execPath, [path.join(__dirname, "cleanup-version-artifacts.cjs")], {
    cwd: projectRoot,
    stdio: "inherit",
    windowsHide: true,
  });
  if (cleanupResult.error || cleanupResult.status !== 0) {
    throw cleanupResult.error || new Error(`版本交付前清理失败：${cleanupResult.status}`);
  }
  const stageRoot = path.join(projectRoot, "release-next");
  if (!collectDir) fs.mkdirSync(stageRoot, { recursive: true });
  const buildDir = collectDir || fs.mkdtempSync(path.join(stageRoot, "editions-" + stamp + "-"));
  const artifacts = [];
  const verification = [];
  for (const edition of ["lite", "full"]) {
    const outputDir = path.join(buildDir, edition);
    if (!collectDir) {
      console.log(`\nBuilding clean ${edition} edition: ${outputDir}`);
      const result = spawnSync("pnpm.cmd", ["package:win:release"], {
        cwd: projectRoot, shell: true, stdio: "inherit",
        env: { ...process.env, SUYAN_PACKAGE_CONFIRMED: "1", SUYAN_RELEASE_EDITION: edition,
          SUYAN_COMPONENT_RELEASE_DIR: path.resolve(sourceDir),
          PROMPT_PACKAGE_OUTPUT_DIR: path.relative(projectRoot, outputDir) },
      });
      if (result.error || result.status !== 0) throw result.error || new Error(`${edition} 版本打包失败：${result.status}`);
    }
    verification.push(...await verifyReleaseEdition(projectRoot, outputDir, edition));
    for (const installer of [false, true]) {
      const name = releaseArtifactName(edition, installer).replace("${productName}", pkg.build.productName)
        .replace("${version}", pkg.version).replace("${arch}", "x64").replace("${ext}", installer ? "exe" : "zip");
      const file = path.join(outputDir, name);
      if (!fs.existsSync(file)) throw new Error(`缺少产物：${name}`);
      artifacts.push({ name, file, bytes: fs.statSync(file).size, sha256: await fileHash(file) });
    }
  }
  const pendingDelivery = path.join(buildDir, "delivery");
  fs.mkdirSync(pendingDelivery);
  for (const artifact of artifacts) fs.copyFileSync(artifact.file, path.join(pendingDelivery, artifact.name));
  fs.writeFileSync(path.join(pendingDelivery, "SHA256SUMS.txt"), artifacts.map((a) => `${a.sha256}  ${a.name}`).join("\n") + "\n", "utf8");
  fs.writeFileSync(path.join(pendingDelivery, "verification.json"), JSON.stringify(verification, null, 2) + "\n", "utf8");
  fs.writeFileSync(path.join(pendingDelivery, "版本说明.txt"), [
    `素言 v${pkg.version} / Windows x64 / ${new Date().toLocaleString("zh-CN")}`,
    "", "四个包均不携带作者的素材、账号、API 密钥、设置或日志。",
    "便携版：解压到可写目录后运行 素言.exe。安装版：运行 exe，按向导选择安装位置。",
    "无依赖版：保留 Electron、sharp/libvips、Rust Core 等软件必需运行组件；FFmpeg、NSFW、超分和语音模型可在软件中按需安装。",
    "完整依赖版：六类依赖齐全，包括 FFmpeg、sharp/libvips、本地 NSFW（含 ONNX Runtime）、Real-CUGAN 全部 11 个模型、Real-ESRGAN 完整运行组件与全部模型、sherpa-onnx 运行时及最小 Zipformer 14M int8 语音模型。",
    "语音只预装 zipformer-14m-int8；更大的语音模型由用户在软件中按需安装。",
    "可选依赖位于 data/components；sharp 与语音运行时随应用内置。组件目录只含公共运行文件。",
    "AI 在线生成及账号登录仍需联网，完整依赖版不包含在线生图模型或 API 额度。",
    "首次使用会创建本地 data 和 logs。升级到原软件目录会保留用户原有数据；无数据不表示清除旧安装数据。",
    "", ...artifacts.map((a) => `${a.name}  ${(a.bytes / 1024 / 1024).toFixed(1)} MiB`),
    "", "SHA256SUMS.txt 用于校验下载是否完整。", "",
  ].join("\r\n"), "utf8");
  await generateUpdateRelease({ buildDir, deliveryDir: pendingDelivery, baseUrl });
  fs.mkdirSync(deliveryRoot, { recursive: true });
  if (fs.existsSync(deliveryDir)) throw new Error("交付目录已存在，请勿覆盖已有发布产物。");
  await promoteDeliveryDirectory(pendingDelivery, deliveryDir);
  // Only remove automatically created build stages after the four verified packages are durable.
  const cleanup = { staging: collectDir ? "kept-explicit-collect-directory" : removeBuildDirectory(projectRoot, buildDir),
    retention: await retainCurrentRelease(projectRoot) };
  console.log(JSON.stringify({ deliveryDir, artifacts: artifacts.map(({ file, ...artifact }) => ({ ...artifact, file: path.join(deliveryDir, artifact.name) })), cleanup }, null, 2));
}

module.exports = { main, promoteDeliveryDirectory };
if (require.main === module) main().catch((error) => { console.error(error); process.exitCode = 1; });
