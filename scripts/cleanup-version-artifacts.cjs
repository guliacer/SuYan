const fs = require("node:fs");
const path = require("node:path");

const projectRoot = path.resolve(__dirname, "..");
const dryRun = process.argv.includes("--dry-run");
const textExtensions = new Set([
  ".cjs", ".css", ".html", ".js", ".json", ".md", ".mjs", ".ps1", ".py", ".rs", ".sh", ".toml",
  ".ts", ".tsx", ".txt", ".xml", ".yaml", ".yml",
]);
const sourceExtensions = new Set([
  ".c", ".cjs", ".cpp", ".css", ".go", ".h", ".html", ".js", ".jsx", ".md", ".mjs",
  ".ps1", ".py", ".rs", ".sh", ".toml", ".ts", ".tsx",
]);
const generatedExtensions = new Set([
  ".gif", ".jpeg", ".jpg", ".json", ".log", ".png", ".svg", ".trace", ".txt", ".webp", ".yaml", ".yml",
]);
const imageExtensions = new Set([".gif", ".jpeg", ".jpg", ".png", ".svg", ".webp"]);
const ignoredDirectories = new Set([
  ".git", ".playwright-cli", ".pnpm-store", ".workbuddy", ".workbuddy-ai", "dist",
  "dist-electron", "node_modules", "output", "recovery-backups", "release", "release-components",
  "release-next", "_frames", "_frames_ascii", "_frames_png",
]);
const protectedRoots = new Set([
  "data", "library", "logs", "recovery-backups", "release", "release-components", "release-next", "userdata",
]);
const protectedNames = new Set([
  "backup", "backups", "components", "data", "download-cache", "library", "logs", "readme",
  "recovery-backups", "release", "release-components", "release-next", "single-click-backup", "userdata",
]);
const generatedDirectories = [
  ".playwright-cli", "photo/_frames", "photo/_frames_ascii", "photo/_frames_png",
];
// These are known QA outputs, not a wildcard over everything placed in output/.
const generatedOutputDirectories = [
  "action-copy", "ai-settings-selection", "canvas-workspace", "device-ui", "export-progress",
  "last-login-ui", "lexicon-menu", "login-recovery", "module-download-notice", "navigation-glass",
  "playwright", "tag-organization", "theme-roles", "todo-calendar", "todo-export", "upscale-workspace", "work-account",
].map((name) => "output/" + name);
const generatedOutputImages = [
  "prompt-detail-390x844.png", "prompt-detail-768x600.png", "prompt-detail-current.png",
  "visual-life-before.png", "visual-life-diff-mask.png", "visual-life-hover-crop.png", "visual-life-hover.png",
  "visual-life-hover2.png", "visual-life-neutral.png",
].map((name) => "output/" + name);
// Documentation screenshots and startup-gallery assets are intentionally absent.
const legacyUnusedImages = [
  "photo/本地素材导入.gif", "photo/分类-标签-参数页面.gif", "photo/分享与导入.gif", "photo/去重-压缩.gif",
  "photo/启动图库.gif", "photo/界面展示.gif", "photo/网络素材导入.gif", "photo/赞助-微信.png",
  "photo/赞助-支付宝.jpg", "photo/AI分析操作指引.gif", "photo/API模型设置.gif", "photo/NSFW分级.gif",
];
const allowlistedTargets = new Set([
  ...generatedDirectories, ...generatedOutputDirectories, ...generatedOutputImages, ...legacyUnusedImages,
]);

function existingStat(targetPath) {
  try {
    return fs.lstatSync(targetPath);
  } catch (error) {
    if (error && error.code === "ENOENT") return null;
    throw error;
  }
}

function resolveTarget(relativePath) {
  const targetPath = path.resolve(projectRoot, relativePath);
  const normalized = path.relative(projectRoot, targetPath).split(path.sep).join("/");
  if (!normalized || normalized === "." || normalized === ".." || normalized.startsWith("../") || path.isAbsolute(normalized)) {
    throw new Error("Refusing to remove path outside project: " + targetPath);
  }
  const parts = normalized.toLowerCase().split("/");
  if (protectedRoots.has(parts[0]) || parts.some((part) => protectedNames.has(part)) ||
      normalized.toLowerCase() === "output/readme-screenshots" ||
      normalized.toLowerCase().startsWith("output/readme-screenshots/")) {
    throw new Error("Refusing to remove protected project data: " + normalized);
  }
  let ancestor = projectRoot;
  for (const part of normalized.split("/")) {
    ancestor = path.join(ancestor, part);
    const stat = existingStat(ancestor);
    if (!stat) break;
    if (stat.isSymbolicLink()) throw new Error("Refusing cleanup through a symlink or junction: " + ancestor);
  }
  return targetPath;
}

function assertAllowlisted(relativePath) {
  if (!allowlistedTargets.has(relativePath) && !/^output\/upscale-live\/run-\d{13}$/.test(relativePath)) {
    throw new Error("Refusing to remove non-allowlisted project file: " + relativePath);
  }
}

function collectTextCorpus(directory = projectRoot, chunks = []) {
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    const targetPath = path.join(directory, entry.name);
    const relativePath = path.relative(projectRoot, targetPath).split(path.sep).join("/");
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) collectTextCorpus(targetPath, chunks);
      continue;
    }
    if (relativePath === "scripts/cleanup-version-artifacts.cjs") continue;
    if (!entry.isFile() || !textExtensions.has(path.extname(entry.name).toLowerCase())) continue;
    // A failed reference scan must stop cleanup instead of classifying unreadable text as unused.
    chunks.push(fs.readFileSync(targetPath, "utf8").toLowerCase());
  }
  return chunks;
}

function imageIsReferenced(relativePath, corpus) {
  const normalizedPath = relativePath.replace(/\\/g, "/").toLowerCase();
  const basename = path.posix.basename(normalizedPath);
  const unicodeEscaped = normalizedPath.replace(/[^\x00-\x7f]/g,
    (char) => "\\u" + char.charCodeAt(0).toString(16).padStart(4, "0"));
  const variants = [normalizedPath, normalizedPath.replace(/\//g, "\\"), basename,
    encodeURI(normalizedPath).toLowerCase(), encodeURI(basename).toLowerCase(),
    unicodeEscaped, path.posix.basename(unicodeEscaped)];
  return variants.some((variant) => corpus.includes(variant));
}

function inspectGeneratedTree(targetPath, corpus) {
  const stat = existingStat(targetPath);
  if (!stat) return { safe: true, files: 0, bytes: 0 };
  if (stat.isSymbolicLink()) throw new Error("Refusing cleanup of a symlink or junction: " + targetPath);
  const name = path.basename(targetPath).toLowerCase();
  if (protectedNames.has(name) || /(?:^|[-.])(?:library|account|prompts|manifest|.*settings)\.json(?:\.|$)/i.test(name)) {
    return { safe: false, files: 0, bytes: 0 };
  }
  if (stat.isDirectory()) {
    const summary = { safe: true, files: 0, bytes: 0 };
    for (const child of fs.readdirSync(targetPath)) {
      const inspected = inspectGeneratedTree(path.join(targetPath, child), corpus);
      if (!inspected.safe) return { safe: false, files: 0, bytes: 0 };
      summary.files += inspected.files;
      summary.bytes += inspected.bytes;
    }
    return summary;
  }
  if (!stat.isFile()) return { safe: false, files: 0, bytes: 0 };
  const extension = path.extname(name);
  const isTraceArchive = extension === ".zip" && /^(?:trace|playwright-trace)(?:[-._].*)?\.zip$/i.test(name);
  if (sourceExtensions.has(extension) || (!generatedExtensions.has(extension) && !isTraceArchive)) {
    return { safe: false, files: 0, bytes: 0 };
  }
  const relativePath = path.relative(projectRoot, targetPath).split(path.sep).join("/");
  if (corpus && imageExtensions.has(extension) && imageIsReferenced(relativePath, corpus)) {
    return { safe: false, files: 0, bytes: 0 };
  }
  return { safe: true, files: 1, bytes: stat.size };
}

function addIfGenerated(plan, relativePath, reason, corpus) {
  assertAllowlisted(relativePath);
  const targetPath = resolveTarget(relativePath);
  if (!existingStat(targetPath)) return;
  const inspected = inspectGeneratedTree(targetPath, corpus);
  if (inspected.safe) plan.push({ relativePath, targetPath, reason, files: inspected.files, bytes: inspected.bytes });
}

function collectOutputEntries(plan, corpus) {
  const outputPath = resolveTarget("output");
  if (!existingStat(outputPath)) return;
  for (const relativePath of generatedOutputDirectories) {
    addIfGenerated(plan, relativePath, "Confirmed generated QA directory", corpus);
  }
  for (const relativePath of generatedOutputImages) {
    addIfGenerated(plan, relativePath, "Known generated QA screenshot", corpus);
  }
  const livePath = resolveTarget("output/upscale-live");
  if (!existingStat(livePath)) return;
  for (const entry of fs.readdirSync(livePath, { withFileTypes: true })) {
    if (/^run-\d{13}$/.test(entry.name)) {
      addIfGenerated(plan, "output/upscale-live/" + entry.name, "Generated upscale test run without source or user data", corpus);
    }
  }
}

function collectPlan() {
  const plan = [];
  const chunks = collectTextCorpus();
  const outputPath = resolveTarget("output");
  if (existingStat(outputPath)) {
    // Preserved root-level QA helpers and handoff documents may refer to screenshots.
    for (const entry of fs.readdirSync(outputPath, { withFileTypes: true })) {
      if (entry.isFile() && sourceExtensions.has(path.extname(entry.name).toLowerCase())) {
        chunks.push(fs.readFileSync(path.join(outputPath, entry.name), "utf8").toLowerCase());
      }
    }
  }
  const corpus = chunks.join("\n");
  for (const relativePath of generatedDirectories) {
    addIfGenerated(plan, relativePath, "Generated browser session or GIF frame", corpus);
  }
  collectOutputEntries(plan, corpus);
  for (const relativePath of legacyUnusedImages) {
    addIfGenerated(plan, relativePath, "Confirmed unreferenced legacy image", corpus);
  }
  return plan;
}

// Use file unlink + empty-directory removal so older Windows runtimes cannot silently miss Unicode paths.
function removeGeneratedTree(targetPath) {
  const relativePath = path.relative(projectRoot, targetPath).split(path.sep).join("/");
  if (resolveTarget(relativePath) !== targetPath) throw new Error("Cleanup target changed during removal: " + relativePath);
  const stat = existingStat(targetPath);
  if (!stat) return;
  if (!inspectGeneratedTree(targetPath).safe) {
    throw new Error("Refusing to remove protected or non-generated content during cleanup: " + relativePath);
  }
  if (stat.isDirectory()) {
    for (const child of fs.readdirSync(targetPath)) removeGeneratedTree(path.join(targetPath, child));
    fs.rmdirSync(targetPath);
  } else {
    fs.unlinkSync(targetPath);
  }
}

function removeEntry(entry) {
  const targetPath = resolveTarget(entry.relativePath);
  assertAllowlisted(entry.relativePath);
  if (targetPath !== entry.targetPath) throw new Error("Cleanup target changed after planning: " + entry.relativePath);
  if (!inspectGeneratedTree(targetPath).safe) {
    throw new Error("Refusing to remove protected or non-generated content added after planning: " + entry.relativePath);
  }
  removeGeneratedTree(targetPath);
}

function main() {
  const plan = collectPlan();
  const files = plan.reduce((sum, entry) => sum + entry.files, 0);
  const bytes = plan.reduce((sum, entry) => sum + entry.bytes, 0);
  if (dryRun) {
    console.log("Version artifact cleanup dry run:");
    for (const entry of plan) console.log("- " + entry.relativePath + " (" + entry.reason + ")");
    console.log("Planned removals: " + plan.length + " entries / " + files + " files / " + (bytes / 1024 / 1024).toFixed(2) + " MiB");
    return;
  }
  for (const entry of plan) removeEntry(entry);
  const remaining = plan.filter((entry) => existingStat(entry.targetPath));
  if (remaining.length > 0) throw new Error("Cleanup incomplete: " + remaining.map((entry) => entry.relativePath).join(", "));
  console.log("Version artifact cleanup complete: removed " + plan.length + " entries / " + files + " files / " + (bytes / 1024 / 1024).toFixed(2) + " MiB.");
  console.log("Preserved source and tests, documentation images, startup assets, user data, model/download caches, backups and handoff notes.");
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  }
}

module.exports = { collectPlan, removeEntry };
