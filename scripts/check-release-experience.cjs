// Release-experience checks validate source metadata and types; importing has no side effects.
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const { spawnSync } = require("node:child_process");
const projectRoot = path.resolve(__dirname, "..");
function readTsExports(file) {
  const source = fs.readFileSync(file, "utf8");
  const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, { exports }, { filename: file, timeout: 2000 });
  return exports;
}
function collectJsxAnchors(root) {
  const anchors = new Set();
  function visitFile(file) {
    const source = ts.createSourceFile(file, fs.readFileSync(file, "utf8"), ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    function visit(node) {
      if (ts.isJsxAttribute(node) && node.name.getText(source) === "data-feature-guide") {
        const initializer = node.initializer;
        const value = initializer && ts.isStringLiteral(initializer) ? initializer : initializer && ts.isJsxExpression(initializer) ? initializer.expression : null;
        if (value && ts.isStringLiteral(value)) anchors.add(value.text);
      }
      ts.forEachChild(node, visit);
    }
    visit(source);
  }
  function walk(dir) {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.isSymbolicLink()) continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile() && entry.name.endsWith(".tsx")) visitFile(full);
    }
  }
  walk(path.join(root, "src"));
  return anchors;
}
function readReleaseExperienceInputs(root = projectRoot) {
  const pkg = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  const base = path.join(root, "src/features/library/components");
  return {
    version: pkg.version,
    manifest: JSON.parse(fs.readFileSync(path.join(base, "releaseExperience.json"), "utf8")),
    guideDefinitions: readTsExports(path.join(base, "featureGuides.ts")).featureGuideDefinitions,
    translations: readTsExports(path.join(base, "featureGuideTranslations.ts")).featureGuideTranslations,
    anchors: collectJsxAnchors(root),
    notes: fs.readFileSync(path.join(root, "docs/releases/v" + pkg.version + ".md"), "utf8"),
  };
}
function validateReleaseExperience({ version, manifest, guideDefinitions, translations, anchors, notes }) {
  const errors = [];
  if (!manifest || typeof manifest !== "object") return ["缺少本版本引导清单。"];
  if (manifest.schemaVersion !== 1) errors.push("引导清单 schemaVersion 必须为 1。");
  if (manifest.version !== version) errors.push("新版引导仍是 v" + manifest.version + "，当前软件为 v" + version + "；必须更新本版本引导。");
  const highlights = Array.isArray(manifest.highlights) ? manifest.highlights : [];
  if (highlights.length < 1 || highlights.length > 6) errors.push("本版本必须有 1–6 组实际更新引导。");
  const revised = Array.isArray(manifest.updatedGuideIds) ? manifest.updatedGuideIds : [];
  if (!Array.isArray(manifest.updatedGuideIds) || new Set(revised).size !== revised.length) errors.push("更新引导 ID 清单缺失或重复。");
  for (const id of revised) if (!guideDefinitions?.[id]) errors.push("更新引导不存在：" + id);
  const marker = String(notes).match(/<!--\s*release-experience:\s*([\s\S]*?)-->/i);
  const documentedIds = new Set(marker ? marker[1].trim().split(/\s+/) : []);
  const ids = new Set();
  const inspectedGuides = new Set();
  function inspectCopy(copy, label) {
    if (typeof copy !== "string" || !copy.trim()) { errors.push(label + "文案为空。"); return; }
    if (/(?:TODO|TBD|待补充|待填写|占位|\uFFFD)/i.test(copy)) errors.push(label + "仍含占位或乱码文案。");
    const english = translations?.[copy];
    if (typeof english !== "string" || !english.trim() || english === copy || /[\u3400-\u9fff]/.test(english)) errors.push(label + "缺少完整英文引导：" + copy);
  }
  for (const item of highlights) {
    if (!item || typeof item !== "object") { errors.push("更新引导条目无效。"); continue; }
    if (typeof item.id !== "string" || !/^[a-z][a-z0-9-]*$/.test(item.id) || ids.has(item.id)) errors.push("更新主题 ID 缺失或重复。");
    ids.add(item.id);
    if (!["microphone", "sliders", "waveform", "image"].includes(item.icon)) errors.push("更新主题图标无效：" + item.id);
    inspectCopy(item.title, "更新标题："); inspectCopy(item.description, "更新说明：");
    if (!documentedIds.has(item.id)) errors.push("发布说明未登记引导主题：" + item.id);
    const guideIds = Array.isArray(item.guideIds) ? item.guideIds : [];
    const targets = Array.isArray(item.requiredTargets) ? item.requiredTargets : [];
    if (guideIds.length === 0 || targets.length === 0) errors.push("新功能必须绑定实际功能引导和真实界面锚点：" + item.id);
    const coveredTargets = new Set();
    for (const guideId of guideIds) {
      const guide = guideDefinitions?.[guideId];
      if (!guide || !Array.isArray(guide.steps) || guide.steps.length === 0) { errors.push("功能引导缺失或没有步骤：" + guideId); continue; }
      for (const step of guide.steps) {
        for (const match of String(step.target ?? "").matchAll(/\[data-feature-guide=["']([^"']+)["']\]/g)) coveredTargets.add(match[1]);
      }
      if (!inspectedGuides.has(guideId)) {
        inspectedGuides.add(guideId); inspectCopy(guide.title, "功能标题："); inspectCopy(guide.intro, "功能简介：");
        for (const step of guide.steps) { inspectCopy(step.title, "步骤标题："); inspectCopy(step.description, "步骤说明："); if (typeof step.target !== "string" || !step.target.trim()) errors.push("功能引导没有稳定目标：" + guideId); }
      }
    }
    for (const target of targets) {
      if (!anchors?.has(target)) errors.push("新功能缺少真实界面锚点：" + target);
      if (!coveredTargets.has(target)) errors.push("新控件尚未进入对应功能引导：" + target);
    }
  }
  return errors;
}
function runReleaseExperienceCheck(root = projectRoot, { staticOnly = false, spawn = spawnSync } = {}) {
  const input = readReleaseExperienceInputs(root);
  const errors = validateReleaseExperience(input);
  if (errors.length) throw new Error("发布体验质检失败：\n- " + errors.join("\n- "));
  if (!staticOnly) {
    for (const config of ["tsconfig.json", "tsconfig.electron.json"]) {
      const result = spawn(process.execPath, [path.join(root, "node_modules/typescript/bin/tsc"), "--noEmit", "-p", config], { cwd: root, stdio: "inherit", windowsHide: true });
      if (result.error || result.status !== 0) throw result.error || new Error("发布体验类型检查失败：" + config);
    }
  }
  const report = { version: input.version, highlights: input.manifest.highlights.length, revisedGuides: input.manifest.updatedGuideIds, typechecksRun: !staticOnly };
  console.log("发布体验质检通过：" + JSON.stringify(report));
  return report;
}
function main(args = process.argv.slice(2)) {
  if (args.length > 1 || (args.length === 1 && args[0] !== "--static")) throw new Error("仅支持无参数完整质检，或 --static 仅检查引导清单。");
  return runReleaseExperienceCheck(projectRoot, { staticOnly: args.includes("--static") });
}
module.exports = { validateReleaseExperience, readReleaseExperienceInputs, runReleaseExperienceCheck, main };
if (require.main === module) { try { main(); } catch (error) { console.error(error.message); process.exitCode = 1; } }
