const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { releaseArtifactName } = require("./release-editions.cjs");
const { resolveUpdateBaseUrl } = require("./update-release-target.cjs");
const projectRoot = path.resolve(__dirname, "..");
const publicKey = ["-----BEGIN PUBLIC KEY-----", "MCowBQYDK2VwAyEADRSPA0c2UKJscTAf4M2aamEEDMMB/lrkQXVO+net0jg=", "-----END PUBLIC KEY-----", ""].join("\n");
const channels = ["installer", "portable"];
function sha256(data) { return crypto.createHash("sha256").update(data).digest("hex"); }
async function hashFile(file) { const hash = crypto.createHash("sha256"); for await (const chunk of fs.createReadStream(file)) hash.update(chunk); return hash.digest("hex"); }
function sign(payload, key) { return { payload, signature: crypto.sign(null, Buffer.from(JSON.stringify(payload), "utf8"), key).toString("base64") }; }
function verify(raw) {
  const envelope = JSON.parse(raw.toString("utf8"));
  if (!envelope?.payload || typeof envelope.signature !== "string" || !crypto.verify(null, Buffer.from(JSON.stringify(envelope.payload), "utf8"), publicKey, Buffer.from(envelope.signature, "base64"))) throw new Error("Update manifest signature is invalid.");
  return envelope.payload;
}
function updateUrl(base, relative) { return base.replace(/\/$/, "") + "/" + relative.split("/").map(encodeURIComponent).join("/"); }
async function writeSignedJson(file, payload, key) {
  const data = Buffer.from(JSON.stringify(sign(payload, key), null, 2) + "\n", "utf8");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = file + ".tmp-" + process.pid;
  fs.writeFileSync(temp, data); fs.renameSync(temp, file);
  return { bytes: data.length, sha256: sha256(data) };
}
function excludedTree(relative){const lower=relative.replace(/\\/g,"/").toLowerCase();return lower==="data"||lower.startsWith("data/")||lower==="logs"||lower.startsWith("logs/")||lower==="resources/asr-runtime"||lower.startsWith("resources/asr-runtime/")||lower===".suyan-update-backups"||lower.startsWith(".suyan-update-backups/")||lower===".suyan-updates"||lower.startsWith(".suyan-updates/");}
function shouldInclude(relative){return !excludedTree(relative)&&relative.replace(/\\/g,"/").toLowerCase()!==".suyan-install-kind";}
async function inventory(root){const result=[];async function visit(folder){for(const entry of fs.readdirSync(folder,{withFileTypes:true})){const absolute=path.join(folder,entry.name);const relative=path.relative(root,absolute).split(path.sep).join("/");if(excludedTree(relative))continue;if(entry.isSymbolicLink())throw new Error("Update payload cannot contain symbolic links: "+relative);if(entry.isDirectory())await visit(absolute);else if(entry.isFile()&&shouldInclude(relative)){const stat=fs.statSync(absolute);result.push({path:relative,size:stat.size,sha256:await hashFile(absolute),source:absolute});}}}await visit(root);result.sort((a,b)=>a.path.localeCompare(b.path,"en"));return result;}

async function generate({ deliveryDir, baseUrl } = {}) {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  const version = String(pkg.version).replace(/^v/i, "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error("package.json version must be stable semver.");
  const base = resolveUpdateBaseUrl(baseUrl);
  const keyPath = process.env.SUYAN_UPDATE_SIGNING_KEY_PATH || path.join(projectRoot, ".secrets", "update-signing.private.pem");
  const privateKey = crypto.createPrivateKey(fs.readFileSync(keyPath));
  if (crypto.createPublicKey(privateKey).export({ type: "spki", format: "pem" }).toString().trim() !== publicKey.trim()) throw new Error("Update signing key does not match the pinned public key.");
  const delivery = path.resolve(deliveryDir || path.join(projectRoot, "release", "素言-各个版本", "素言-v" + version));
  const output = path.join(delivery, "updates");
  if (fs.existsSync(output)) throw new Error("Update output already exists; do not replace signed release metadata.");
  const downloads = [];
  // 发布包不再区分依赖版本：每个通道只提供安装版与便携版两个不带可选依赖的包。
  // edition 固定为 lite 仅为兼容现有客户端下载项 id（lite-installer / lite-portable）。
  const edition = "lite";
  for (const kind of ["installer", "portable"]) {
    const fileName = releaseArtifactName(edition, kind === "installer").replace("${productName}", pkg.build.productName).replace("${version}", version).replace("${arch}", "x64").replace("${ext}", kind === "installer" ? "exe" : "zip");
    const file = path.join(delivery, fileName);
    const stat = fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.size <= 0) throw new Error("Missing complete release package: " + fileName);
    downloads.push({ id: edition + "-" + kind, edition, kind, fileName, url: updateUrl(base, "releases/v" + version + "/packages/" + fileName), bytes: stat.size, sha256: await hashFile(file) });
  }
  const backupSources = JSON.parse(fs.readFileSync(path.join(projectRoot, "config", "update-backup-sources.json"), "utf8"));
  const dependencySources = JSON.parse(fs.readFileSync(path.join(projectRoot, "config", "dependency-sources.json"), "utf8"));
  // Fixed, version-independent references to the dependency address manifest on GitHub and R2.
  // backupSources stays embedded for backward compatibility with older clients.
  const dependencySourcesRef = {
    version: dependencySources.schemaVersion,
    sources: dependencySources.sources,
    onlineInstall: dependencySources.onlineInstall,
    fixed: dependencySources.fixedReferences,
  };
  const notesFile = path.join(projectRoot, "docs", "releases", "v" + version + ".md");
  const releaseNotes = fs.readFileSync(notesFile, "utf8").slice(0, 80000);
  const publishedAt = new Date().toISOString();
  const latestChannels = {};
  for (const channel of channels) {
    const payload = { schemaVersion: 1, product: "suyan", channel, version, updateMethod: "manual-full", publishedAt, releaseNotes, downloads, backupSources, dependencySources: dependencySourcesRef, githubReleaseUrl: "https://github.com/guliacer/SuYan/releases/tag/v" + version };
    const relative = "releases/v" + version + "/" + channel + "/manifest.json";
    const meta = await writeSignedJson(path.join(output, relative), payload, privateKey);
    latestChannels[channel] = { manifestUrl: updateUrl(base, relative), manifestSha256: meta.sha256 };
  }
  await writeSignedJson(path.join(output, "latest.json"), { schemaVersion: 1, product: "suyan", version, channels: latestChannels }, privateKey);
  console.log(JSON.stringify({ version, output, packages: downloads.map(({ id, bytes }) => ({ id, bytes })), method: "manual-full" }, null, 2));
  return output;
}
module.exports = { generate, inventory, sign, verify };
if (require.main === module) generate({ deliveryDir: process.argv[3], baseUrl: process.argv[4] }).catch((error) => { console.error(error.message); process.exitCode = 1; });
