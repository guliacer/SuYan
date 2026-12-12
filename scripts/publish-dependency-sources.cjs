// Publish the version-independent dependency address manifest to a fixed GitHub Release.
// Every app release references the same stable URL, so this asset is uploaded only when its
// content actually changes — never once per app release.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { spawnSync } = require("node:child_process");

const root = path.resolve(__dirname, "..");
const TAG = "dependency-sources";
const ASSET = "dependency-sources.json";
const FILE = path.join(root, "config", ASSET);

function sha256(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

function run(args, options = {}) {
  const result = spawnSync("gh", args, {
    cwd: root, encoding: "utf8", windowsHide: true, ...options,
  });
  if (result.error) throw result.error;
  return result;
}

function validate(payload) {
  if (!payload || payload.schemaVersion !== 1 || payload.product !== "suyan") {
    throw new Error("依赖信息文件 schemaVersion / product 无效。");
  }
  if (typeof payload.sources?.quark?.url !== "string" || typeof payload.sources?.baidu?.url !== "string" ||
      typeof payload.sources?.baidu?.extractionCode !== "string" || typeof payload.onlineInstall?.releasePage !== "string") {
    throw new Error("依赖信息文件缺少有效的网盘地址或在线安装入口。");
  }
  for (const field of ["github", "r2"]) {
    const url = payload.fixedReferences?.[field];
    if (typeof url !== "string" || !url.startsWith("https://")) throw new Error("固定引用地址无效：" + field);
  }
}

async function main() {
  const args = process.argv.slice(2);
  const checkOnly = args.includes("--check");
  if (args.some((arg) => arg !== "--check")) throw new Error("用法：node scripts/publish-dependency-sources.cjs [--check]");

  const raw = fs.readFileSync(FILE, "utf8");
  const payload = JSON.parse(raw);
  validate(payload);
  const localHash = sha256(FILE);
  console.log(`已校验依赖信息文件，本地 SHA-256: ${localHash}`);

  const view = run(["release", "view", TAG, "--json", "assets"]);
  if (view.status !== 0) {
    if (checkOnly) {
      console.log(`[--check] 固定发布资产 Release ${TAG} 尚不存在。`);
      return;
    }
    const notes = "素言依赖下载地址的固定引用。此 Release 长期保留，随依赖地址变更更新附件；应用各版本均引用同一地址。\n\n原项目地址：https://github.com/guliacer/SuYan";
    const created = run(["release", "create", TAG, FILE + "#" + ASSET, "--title", "依赖地址信息（固定引用）", "--notes", notes]);
    if (created.status !== 0) throw new Error("创建固定发布资产 Release 失败：" + (created.stderr || created.stdout).trim());
    console.log(`已创建固定发布资产 Release ${TAG} 并上传 ${ASSET}。`);
    return;
  }

  const assets = JSON.parse(view.stdout || "{}").assets || [];
  const existing = assets.find((asset) => asset.name === ASSET);
  if (!existing) {
    if (checkOnly) {
      console.log(`[--check] 固定发布资产 Release ${TAG} 缺少附件 ${ASSET}。`);
      return;
    }
    const uploaded = run(["release", "upload", TAG, FILE + "#" + ASSET, "--clobber"]);
    if (uploaded.status !== 0) throw new Error("上传依赖信息附件失败：" + (uploaded.stderr || uploaded.stdout).trim());
    console.log(`已向 ${TAG} 上传 ${ASSET}。`);
    return;
  }

  // Compare by digest field exposed by gh; fall back to downloading and hashing.
  let remoteHash = (existing.digest || "").replace(/^sha256:/, "").toLowerCase();
  if (!/^[a-f0-9]{64}$/.test(remoteHash)) {
    const dl = run(["api", existing.url, "--jq", ".", "-H", "Accept: application/octet-stream"], { encoding: "buffer" });
    if (dl.status === 0) remoteHash = crypto.createHash("sha256").update(dl.stdout).digest("hex");
  }
  if (remoteHash === localHash) {
    console.log(`[--check] ${TAG} 上的 ${ASSET} 已是最新，无需上传。`);
    return;
  }
  if (checkOnly) {
    console.log(`[--check] ${TAG} 上的 ${ASSET} 内容已变化，需要执行一次发布。`);
    return;
  }
  const uploaded = run(["release", "upload", TAG, FILE + "#" + ASSET, "--clobber"]);
  if (uploaded.status !== 0) throw new Error("更新依赖信息附件失败：" + (uploaded.stderr || uploaded.stdout).trim());
  console.log(`已更新 ${TAG} 上的 ${ASSET}。`);
}

module.exports = { main, validate, TAG, ASSET };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
