// Clean editions: signed components and pinned upstream hashes only; never copy personal data.
const fs = require("node:fs");
const path = require("node:path");
const { createRequire } = require("node:module");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { BUNDLED_ASR_MODEL_ID, BUNDLED_ASR_COMPONENTS, FULL_DEPENDENCY_GROUPS } = require("./release-dependency-policy.cjs");

function resolveReleaseEdition(value) {
  const edition = String(value || "").trim().toLowerCase();
  if (!["", "lite", "full"].includes(edition)) throw new Error(`未知发布版本：${edition}`);
  return edition;
}

function releaseArtifactName(edition, installer = false) {
  edition = resolveReleaseEdition(edition);
  if (!edition) {
    return installer ? "${productName}-Setup-${version}.${ext}" : "${productName}-Portable-${version}.${ext}";
  }
  return `\${productName}-v\${version}-${installer ? "安装版" : "便携版"}-${edition === "full" ? "完整依赖" : "无依赖"}.\${ext}`;
}

function componentDefinitions(config) {
  return [
    { id: config.FFMPEG_COMPONENT_ID, version: config.FFMPEG_COMPONENT_VERSION,
      folder: config.FFMPEG_COMPONENT_VERSION, limits: config.DEFAULT_COMPONENT_LIMITS },
    { id: config.NSFW_COMPONENT_ID, version: config.NSFW_COMPONENT_VERSION,
      folder: `nsfw-${config.NSFW_COMPONENT_VERSION}-signed`, limits: config.NSFW_COMPONENT_LIMITS },
    ...BUNDLED_ASR_COMPONENTS.map((entry) => ({ ...entry, folder: entry.id, limits: {
      maxArchiveBytes: 512 * 1024 * 1024, maxEntryBytes: 512 * 1024 * 1024,
      maxTotalUncompressedBytes: 768 * 1024 * 1024, maxEntries: 64,
    } })),
  ];
}

function loadReleaseSource(projectRoot, relativePath) {
  // Source-only preflight also works in a clean checkout before build:electron exists.
  const filename = path.join(projectRoot, relativePath);
  const ts = require("typescript");
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, esModuleInterop: true },
    fileName: filename,
  }).outputText;
  const loaded = { exports: {} };
  new Function("require", "module", "exports", "__filename", "__dirname", output)(
    createRequire(filename), loaded, loaded.exports, filename, path.dirname(filename));
  return loaded.exports;
}

function loadComponentTools(projectRoot) {
  return {
    config: loadReleaseSource(projectRoot, "electron/main/modules/componentConfig.ts"),
    security: loadReleaseSource(projectRoot, "electron/main/modules/componentSecurity.ts"),
  };
}

async function stageSignedReleaseComponents(projectRoot, stageDir, sourceDir) {
  if (!sourceDir) throw new Error("完整依赖版需要 SUYAN_COMPONENT_RELEASE_DIR 指向签名组件备份目录。");
  assertReleaseDependencyPolicy(projectRoot);
  const { config, security } = loadComponentTools(projectRoot);
  const JSZip = require("jszip");
  const bundled = [];
  for (const definition of componentDefinitions(config)) {
    const source = path.resolve(sourceDir, definition.folder);
    const raw = fs.readFileSync(path.join(source, "manifest.json"));
    const signature = fs.readFileSync(path.join(source, "manifest.json.sig"));
    if (!security.verifyEd25519Signature(raw, signature, config.COMPONENT_SIGNING_PUBLIC_KEY_PEM)) {
      throw new Error(`组件签名验证失败：${definition.id}`);
    }
    const manifest = security.parseComponentManifest(raw);
    if (manifest.componentId !== definition.id || manifest.version !== definition.version ||
        manifest.platform !== config.CURRENT_COMPONENT_PLATFORM) {
      throw new Error(`组件版本或平台不匹配：${definition.id}`);
    }
    const archive = fs.readFileSync(path.join(source, security.assertSafeRelativePath(manifest.archive.name)));
    if (archive.length !== manifest.archive.size || !security.verifySha256(archive, manifest.archive.sha256)) {
      throw new Error(`组件压缩包校验失败：${definition.id}`);
    }
    const componentRoot = path.join(stageDir, "data/components", definition.id);
    const destination = path.join(componentRoot, definition.version, manifest.platform);
    if (fs.existsSync(componentRoot)) throw new Error(`组件暂存目录必须为空：${definition.id}`);
    const extracted = await security.safeExtractZip(archive, destination, definition.limits, (buffer) => JSZip.loadAsync(buffer));
    const expected = new Set(manifest.files.map((entry) => security.assertSafeRelativePath(entry.name)));
    if (extracted.files.length !== expected.size || extracted.files.some((entry) => !expected.has(entry))) {
      throw new Error(`组件含未签名文件或缺少文件：${definition.id}`);
    }
    await security.verifyExtractedFiles(destination, manifest.files);
    fs.writeFileSync(path.join(componentRoot, "current.json"), JSON.stringify({
      version: definition.version, platform: manifest.platform,
    }, null, 2) + "\n", "utf8");
    bundled.push(definition.id);
    console.log(`Verified signed release component: ${definition.id}@${definition.version} (${expected.size} files).`);
  }
  bundled.push(...await stageUpscaleReleaseComponents(projectRoot, stageDir, sourceDir));
  assertFullDependencyInventory(projectRoot, stageDir);
  return bundled;
}


function assertReleaseDependencyPolicy(projectRoot) {
  // Parse the real component-manager catalog so newly added groups cannot be silently omitted.
  const ts = require("typescript");
  const ui = path.join(projectRoot, "src/features/library/utils/dependencyDownloads.ts");
  const ast = ts.createSourceFile(ui, fs.readFileSync(ui, "utf8"), ts.ScriptTarget.Latest, true);
  let ids;
  function visit(node) {
    if (ts.isVariableDeclaration(node) && node.name.getText(ast) === "DEPENDENCY_SETUP_ITEMS") {
      if (!node.initializer || !ts.isArrayLiteralExpression(node.initializer)) throw new Error("依赖管理清单格式已变化，请更新发布策略。");
      ids = node.initializer.elements.map((entry) => {
        const prop = entry.properties?.find((p) => p.name?.getText(ast) === "id");
        if (!prop || !ts.isStringLiteral(prop.initializer)) throw new Error("依赖管理清单缺少有效 id。");
        return prop.initializer.text;
      });
    }
    ts.forEachChild(node, visit);
  }
  visit(ast);
  const expected = FULL_DEPENDENCY_GROUPS.map((entry) => entry.id);
  if (!ids || JSON.stringify(ids) !== JSON.stringify(expected)) throw new Error("完整依赖策略与软件组件管理清单不一致，请补齐全部依赖后再打包。");
  const catalog = loadReleaseSource(projectRoot, "electron/main/modules/asr/asrModelCatalog.ts");
  const smallest = Object.values(catalog.ASR_MODEL_DEFINITIONS).sort((a, b) => a.approxBytes - b.approxBytes)[0];
  if (smallest.id !== BUNDLED_ASR_MODEL_ID || catalog.ASR_COMPONENT_VERSION !== BUNDLED_ASR_COMPONENTS[0].version) {
    throw new Error("语音发布策略必须只包含最小模型，模型目录变化后请先更新规则。");
  }
  return FULL_DEPENDENCY_GROUPS;
}

function normalizeReleaseRelativePath(value) {
  return String(value).split(path.sep).join("/").replace(/\\/g, "/");
}

function pruneRealEsrganFiles(root, allowedFiles) {
  const allowed = new Set(allowedFiles.map(normalizeReleaseRelativePath));
  function visit(directory, prefix = "") {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new Error("Real-ESRGAN 组件不允许符号链接：" + relative);
      if (entry.isDirectory()) {
        visit(fullPath, relative);
        if (fs.readdirSync(fullPath).length === 0) fs.rmdirSync(fullPath);
      } else if (entry.isFile()) {
        if (!allowed.has(relative)) fs.unlinkSync(fullPath);
      } else {
        throw new Error("Real-ESRGAN 组件包含未知文件类型：" + relative);
      }
    }
  }
  visit(root);
}

function assertRealEsrganFiles(root, expectedFiles) {
  const expected = new Set(expectedFiles.map(normalizeReleaseRelativePath));
  const actual = [];
  function visit(directory, prefix = "") {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const fullPath = path.join(directory, entry.name);
      const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
      if (entry.isSymbolicLink()) throw new Error("Real-ESRGAN 组件不允许符号链接：" + relative);
      if (entry.isDirectory()) visit(fullPath, relative);
      else if (entry.isFile()) actual.push(relative);
      else throw new Error("Real-ESRGAN 组件包含未知文件类型：" + relative);
    }
  }
  visit(root);
  const actualSet = new Set(actual);
  const extra = actual.filter((file) => !expected.has(file));
  const missing = [...expected].filter((file) => !actualSet.has(file));
  if (extra.length || missing.length || actualSet.size !== expected.size) {
    throw new Error("Real-ESRGAN 文件集不匹配；额外文件：" + (extra.join(", ") || "无") + "；缺失文件：" + (missing.join(", ") || "无"));
  }
  return actual.sort();
}
async function stageUpscaleReleaseComponents(projectRoot, stageDir, sourceDir) {
  const moduleRoot = path.join(projectRoot, "dist-electron/electron/main/upscale");
  const { REAL_CUGAN_ARTIFACTS, REAL_ESRGAN_ARTIFACT, REAL_ESRGAN_REQUIRED_FILES } = require(path.join(moduleRoot, "upscaleManifest.js"));
  const { resolveUpscalePaths } = require(path.join(moduleRoot, "upscalePaths.js"));
  const { installRealCuganModelInPaths, installRealEsrganInPaths } = require(path.join(moduleRoot, "upscaleInstaller.js"));
  const paths = resolveUpscalePaths(path.join(stageDir, "data"));
  for (const dir of [paths.realCuganRoot, paths.realEsrganRoot]) if (fs.existsSync(dir)) throw new Error("超分暂存目录必须为空：" + dir);
  for (const artifact of REAL_CUGAN_ARTIFACTS) {
    const source = path.join(sourceDir, "upscale-cugan/models", artifact.fileName);
    await installRealCuganModelInPaths(paths, artifact, async () => fs.promises.readFile(source));
  }
  const archive = path.join(sourceDir, "upscale-realesrgan", REAL_ESRGAN_ARTIFACT.fileName);
  await installRealEsrganInPaths(paths, REAL_ESRGAN_ARTIFACT, async () => fs.promises.readFile(archive));
  const allowedEsrgan = [...REAL_ESRGAN_REQUIRED_FILES, "manifest.json"];
  pruneRealEsrganFiles(paths.realEsrganRoot, allowedEsrgan);
  assertRealEsrganFiles(paths.realEsrganRoot, allowedEsrgan);
  console.log("Verified pinned upscaling components: Real-CUGAN (" + REAL_CUGAN_ARTIFACTS.length + " models) + Real-ESRGAN (all models).");
  return ["upscale-cugan", "upscale-realesrgan"];
}

function assertFullDependencyInventory(projectRoot, root) {
  assertReleaseDependencyPolicy(projectRoot);
  const components = path.join(root, "data/components");
  const actual = fs.readdirSync(components).sort();
  const expected = FULL_DEPENDENCY_GROUPS.map((entry) => entry.componentId).filter(Boolean).sort();
  if (JSON.stringify(actual) !== JSON.stringify(expected)) throw new Error("完整依赖版必须覆盖六类依赖，且语音只带最小模型：" + actual.join(", "));
  const { REAL_CUGAN_ARTIFACTS, REAL_ESRGAN_REQUIRED_FILES } = loadReleaseSource(projectRoot, "electron/main/upscale/upscaleManifest.ts");
  for (const a of REAL_CUGAN_ARTIFACTS) {
    const bytes = fs.readFileSync(path.join(components, "upscale-cugan/models", a.fileName));
    if (bytes.length !== a.byteSize || crypto.createHash("sha256").update(bytes).digest("hex") !== a.sha256) throw new Error("Real-CUGAN 模型缺失或损坏：" + a.fileName);
  }
  const realesrganRoot = path.join(components, "upscale-realesrgan");
  assertRealEsrganFiles(realesrganRoot, [...REAL_ESRGAN_REQUIRED_FILES, "manifest.json"]);
  for (const file of REAL_ESRGAN_REQUIRED_FILES) if (!fs.statSync(path.join(realesrganRoot, file)).size) throw new Error("Real-ESRGAN 文件缺失：" + file);
  const catalog = loadReleaseSource(projectRoot, "electron/main/modules/asr/asrModelCatalog.ts");
  const asr = BUNDLED_ASR_COMPONENTS[0];
  for (const file of catalog.ASR_MODEL_DEFINITIONS[BUNDLED_ASR_MODEL_ID].files) {
    const bytes = fs.readFileSync(path.join(components, asr.id, asr.version, asr.platform, file.name));
    if (crypto.createHash("sha256").update(bytes).digest("hex") !== file.sha256) throw new Error("最小语音模型缺失或损坏：" + file.name);
  }
  return FULL_DEPENDENCY_GROUPS.map((entry) => ({ ...entry,
    modelCount: entry.id === "real-cugan" ? REAL_CUGAN_ARTIFACTS.length : entry.id === "real-esrgan" ? 5 : entry.id === "asr" ? 1 : undefined,
  }));
}

function walkFiles(root) {
  if (!fs.existsSync(root)) return [];
  const files = [];
  function visit(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const file = path.join(dir, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`发布包不允许符号链接：${file}`);
      if (entry.isDirectory()) visit(file);
      else files.push(path.relative(root, file).replace(/\\/g, "/"));
    }
  }
  visit(root);
  return files.sort();
}

function assertCleanReleaseData(root, edition, allowedComponentFiles = []) {
  if (!["lite", "full"].includes(edition)) throw new Error("清洁包校验必须指定 lite 或 full。");
  const allowed = new Set(allowedComponentFiles.map((file) => `data/components/${file}`));
  const files = walkFiles(root);
  for (const file of files) {
    if (/^(?:logs|library|userData|private|secrets)\//iu.test(file) ||
        /(?:^|\/)(?:library|account|session|ai-settings|proxy-settings|view-settings|window-state|file-dialog-settings)\.json$/iu.test(file) ||
        /(?:^|\/)(?:Cookies|Login Data|Local State)$/iu.test(file)) {
      throw new Error(`发布包包含用户数据：${file}`);
    }
    if (/^data\//iu.test(file) && (edition !== "full" || !allowed.has(file))) {
      throw new Error(`发布包包含非白名单数据：${file}`);
    }
  }
  if (edition === "lite" && fs.existsSync(path.join(root, "data"))) throw new Error("无依赖版不应包含 data 目录。");
  if (edition === "full") {
    if (allowed.size === 0) throw new Error("完整依赖版缺少组件白名单。");
    const expectedIds = FULL_DEPENDENCY_GROUPS.map((entry) => entry.componentId).filter(Boolean).sort();
    const actualIds = fs.readdirSync(path.join(root, "data/components")).sort();
    if (JSON.stringify(actualIds) !== JSON.stringify(expectedIds)) throw new Error("完整依赖版组件缺漏或含额外模型：" + actualIds.join(", "));
    const actual = new Set(files);
    for (const file of allowed) if (!actual.has(file)) throw new Error(`完整依赖版缺少组件：${file}`);
  }
}


function resourceDirectory(root, name) {
  const packaged = path.join(root, "resources", name);
  return fs.existsSync(packaged) ? packaged : path.join(root, name);
}

function checkBundledAsrRuntime(root) {
  const runtime = resourceDirectory(root, "asr-runtime");
  if (!fs.existsSync(path.join(runtime, "asr-worker.cjs"))) throw new Error("语音运行时未随包安装。");
  const sherpa = require(path.join(runtime, "sherpa-onnx-node"));
  const component = BUNDLED_ASR_COMPONENTS[0];
  const model = path.join(root, "data/components", component.id, component.version, component.platform);
  const recognizer = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: {
      encoder: path.join(model, "encoder-epoch-99-avg-1.int8.onnx"),
      decoder: path.join(model, "decoder-epoch-99-avg-1.int8.onnx"),
      joiner: path.join(model, "joiner-epoch-99-avg-1.int8.onnx"),
    }, tokens: path.join(model, "tokens.txt"), numThreads: 2, provider: "cpu", debug: 0 },
  });
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: 16000, samples: new Float32Array(16000) });
  let guard = 0;
  while (recognizer.isReady(stream) && guard++ < 1000) recognizer.decode(stream);
  const result = recognizer.getResult(stream);
  if (typeof result?.text !== "string" || guard >= 1000) throw new Error("最小语音模型离线解码失败。");
  console.log("sherpa-onnx + Zipformer 14M int8: CPU model loading and audio decoding passed.");
}

async function checkAdditionalComponentRuntime(projectRoot, root, ort) {
  console.log("Checking sharp/libvips image processing...");
  const vendor = resourceDirectory(root, "vendor");
  const sharp = createRequire(path.join(vendor, "package.json"))("sharp");
  const png = await sharp({ create: { width: 16, height: 16, channels: 3, background: "#567890" } }).png().toBuffer();
  const image = await sharp(png).metadata();
  if (image.width !== 16 || image.height !== 16) throw new Error("sharp / libvips 图像处理失败。");
  const { REAL_CUGAN_ARTIFACTS } = loadReleaseSource(projectRoot, "electron/main/upscale/upscaleManifest.ts");
  for (const [index, artifact] of REAL_CUGAN_ARTIFACTS.entries()) {
    console.log("Checking Real-CUGAN model: " + artifact.modelId);
    const session = await ort.InferenceSession.create(path.join(root, "data/components/upscale-cugan/models", artifact.fileName), {
      executionProviders: ["cpu"], intraOpNumThreads: 2, interOpNumThreads: 1,
    });
    try {
      if (index === 0) {
        const outputs = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", new Float32Array(3 * 512 * 512), [1, 3, 512, 512]) });
        const output = outputs[session.outputNames[0]];
        if (output.dims.join(",") !== "1,3,1024,1024" || !output.data.every(Number.isFinite)) throw new Error("Real-CUGAN 离线推理失败。");
      }
    } finally { await session.release(); }
  }
  console.log("Checking sherpa-onnx minimum-model decoding...");
  // sherpa and NSFW ship separate ONNX DLL versions; match the app's process isolation.
  execFileSync(process.execPath, ["-e", "require(process.argv[1]).checkBundledAsrRuntime(process.argv[2]);", __filename, root], {
    stdio: "inherit", windowsHide: true, timeout: 120000,
  });
  const tempRoot = require("node:os").tmpdir();
  const temp = fs.mkdtempSync(path.join(tempRoot, "suyan-component-check-"));
  try {
    const input = path.join(temp, "input.png"), output = path.join(temp, "output.png");
    fs.writeFileSync(input, png);
    console.log("Checking Real-ESRGAN offline upscaling...");
    execFileSync(path.join(root, "data/components/upscale-realesrgan/realesrgan-ncnn-vulkan.exe"), [
      "-i", input, "-o", output, "-n", "realesr-animevideov3", "-s", "2", "-t", "32", "-j", "1:1:1",
    ], { cwd: path.join(root, "data/components/upscale-realesrgan"), windowsHide: true, timeout: 120000, maxBuffer: 2 * 1024 * 1024 });
    const result = await sharp(output).metadata();
    if (result.width !== 32 || result.height !== 32) throw new Error("Real-ESRGAN 离线推理结果尺寸错误。");
  } finally {
    if (path.dirname(temp) !== path.resolve(tempRoot) || !path.basename(temp).startsWith("suyan-component-check-")) throw new Error("运行检查临时目录越界。");
    fs.rmSync(temp, { recursive: true, force: true });
  }
  console.log("sharp/libvips image processing, all 11 Real-CUGAN sessions, CUGAN CPU upscaling and Real-ESRGAN Vulkan upscaling passed.");
}

function verifyReleaseComponentSources(projectRoot, sourceDir) {
  assertReleaseDependencyPolicy(projectRoot);
  const { config, security } = loadComponentTools(projectRoot);
  for (const definition of componentDefinitions(config)) {
    const source = path.resolve(sourceDir, definition.folder);
    const raw = fs.readFileSync(path.join(source, "manifest.json"));
    if (!security.verifyEd25519Signature(raw, fs.readFileSync(path.join(source, "manifest.json.sig")), config.COMPONENT_SIGNING_PUBLIC_KEY_PEM)) throw new Error("组件源签名无效：" + definition.id);
    const manifest = security.parseComponentManifest(raw);
    if (manifest.componentId !== definition.id || manifest.version !== definition.version || manifest.platform !== config.CURRENT_COMPONENT_PLATFORM) throw new Error("组件源版本或平台无效：" + definition.id);
    const data = fs.readFileSync(path.join(source, security.assertSafeRelativePath(manifest.archive.name)));
    if (data.length !== manifest.archive.size || !security.verifySha256(data, manifest.archive.sha256)) throw new Error("组件源压缩包校验失败：" + definition.id);
  }
  const { REAL_CUGAN_ARTIFACTS, REAL_ESRGAN_ARTIFACT, REAL_ESRGAN_REQUIRED_FILES } = loadReleaseSource(projectRoot, "electron/main/upscale/upscaleManifest.ts");
  for (const a of [...REAL_CUGAN_ARTIFACTS.map((a) => ({ ...a, source: path.join(sourceDir, "upscale-cugan/models", a.fileName) })),
    { ...REAL_ESRGAN_ARTIFACT, source: path.join(sourceDir, "upscale-realesrgan", REAL_ESRGAN_ARTIFACT.fileName) }]) {
    const bytes = fs.readFileSync(a.source);
    if (bytes.length !== a.byteSize || !security.verifySha256(bytes, a.sha256)) throw new Error("超分组件源缺失或校验失败：" + a.fileName);
  }
  console.log("Release source preflight passed: all six dependency groups; one smallest speech model.");
}

async function checkBundledComponentRuntime(projectRoot, root) {
  assertFullDependencyInventory(projectRoot, root);
  const { config, security } = loadComponentTools(projectRoot);
  const components = path.join(root, "data/components");
  const ffmpeg = path.join(components, config.FFMPEG_COMPONENT_ID, config.FFMPEG_COMPONENT_VERSION,
    config.CURRENT_COMPONENT_PLATFORM, "ffmpeg.exe");
  console.log("Checking FFmpeg execution...");
  if (!await security.selfCheckFfmpeg(ffmpeg)) throw new Error("完整依赖版 FFmpeg 自检失败。");
  const nsfw = path.join(components, config.NSFW_COMPONENT_ID, config.NSFW_COMPONENT_VERSION, config.CURRENT_COMPONENT_PLATFORM);
  console.log("Checking NSFW ONNX CPU inference...");
  const runtimeRequire = createRequire(path.join(nsfw, "package.json"));
  const ort = runtimeRequire("onnxruntime-node");
  const session = await ort.InferenceSession.create(path.join(nsfw, "model/nsfw.onnx"), { executionProviders: ["cpu"] });
  try {
    const result = await session.run({ [session.inputNames[0]]: new ort.Tensor("float32", new Float32Array(384 * 384 * 3), [1, 3, 384, 384]) });
    const values = result[session.outputNames[0]].data;
    if (values.length !== 2 || !Array.from(values).every(Number.isFinite)) throw new Error("NSFW 推理输出异常。");
  } finally {
    await session.release();
  }
  await checkAdditionalComponentRuntime(projectRoot, root, ort);
  console.log("Offline checks passed for all six dependency groups; speech model: " + BUNDLED_ASR_MODEL_ID);
}

module.exports = { resolveReleaseEdition, releaseArtifactName, stageSignedReleaseComponents,
  assertCleanReleaseData, walkFiles, checkBundledComponentRuntime, assertReleaseDependencyPolicy, assertFullDependencyInventory, verifyReleaseComponentSources, checkBundledAsrRuntime,
  pruneRealEsrganFiles, assertRealEsrganFiles };
