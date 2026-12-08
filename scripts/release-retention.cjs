// Keep only verified current release packages; never traverse user-data directories.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { releaseArtifactName } = require("./release-editions.cjs");

function compareVersions(a, b) {
  const aa = a.split(".").map(Number), bb = b.split(".").map(Number);
  for (let i = 0; i < 3; i += 1) if (aa[i] !== bb[i]) return aa[i] - bb[i];
  return 0;
}
function assertContained(root, target) {
  const rel = path.relative(root, target);
  if (!rel || rel.startsWith("..") || path.isAbsolute(rel)) throw new Error("Invalid cleanup target: " + target);
  let cursor = root;
  for (const part of rel.split(path.sep)) {
    cursor = path.join(cursor, part);
    if (fs.lstatSync(cursor).isSymbolicLink()) throw new Error("Cleanup cannot traverse links: " + cursor);
  }
}
function filesIn(directory) {
  const files = [];
  function visit(folder) {
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      const file = path.join(folder, entry.name);
      if (entry.isSymbolicLink()) throw new Error("Cleanup cannot traverse links: " + file);
      if (entry.isDirectory()) visit(file);
      else if (entry.isFile()) files.push({ file, relative: path.relative(directory, file).split(path.sep).join("/"), bytes: fs.statSync(file).size });
      else throw new Error("Unknown cleanup entry: " + file);
    }
  }
  visit(directory);
  return files;
}
function removeGeneratedTree(directory) {
  const stat = fs.lstatSync(directory);
  if (stat.isSymbolicLink()) throw new Error("Cleanup cannot traverse links: " + directory);
  if (stat.isDirectory()) {
    for (const name of fs.readdirSync(directory)) removeGeneratedTree(path.join(directory, name));
    fs.rmdirSync(directory);
  } else {
    fs.unlinkSync(directory);
  }
  if (fs.existsSync(directory)) throw new Error("Cleanup did not remove: " + directory);
}
function removeVerificationDirectory(outputDir, directory) {
  if (path.dirname(directory) !== outputDir || !/^verify-(?:app-)?[a-zA-Z0-9]+$/.test(path.basename(directory))) throw new Error("Invalid verification directory.");
  assertContained(outputDir, directory);
  filesIn(directory);
  removeGeneratedTree(directory);
}
function removeBuildDirectory(projectRoot, directory) {
  const parent = path.join(projectRoot, "release-next");
  if (path.dirname(directory) !== parent || !/^editions-\d{8}T\d{6}Z-[a-zA-Z0-9]+$/.test(path.basename(directory))) throw new Error("Invalid generated build directory.");
  assertContained(projectRoot, directory);
  const files = filesIn(directory);
  removeGeneratedTree(directory);
  return { path: directory, files: files.length, bytes: files.reduce((sum, file) => sum + file.bytes, 0) };
}
async function hashFile(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
function artifactNames(pkg, version) {
  return ["lite", "full"].flatMap((edition) => [false, true].map((installer) => releaseArtifactName(edition, installer)
    .replace("${productName}", pkg.build.productName).replace("${version}", version).replace("${arch}", "x64").replace("${ext}", installer ? "exe" : "zip")));
}
async function retainCurrentRelease(projectRoot) {
  const pkg = JSON.parse(fs.readFileSync(path.join(projectRoot, "package.json"), "utf8"));
  if (!/^\d+\.\d+\.\d+$/.test(pkg.version)) throw new Error("Retention requires a stable release version.");
  const releaseRoot = path.join(projectRoot, "release");
  const deliveryRoot = path.join(releaseRoot, "素言-各个版本");
  const current = path.join(deliveryRoot, "素言-v" + pkg.version);
  assertContained(projectRoot, current);
  const checksums = new Map(fs.readFileSync(path.join(current, "SHA256SUMS.txt"), "utf8").trim().split(/\r?\n/).map((line) => {
    const match = /^([a-f0-9]{64})  (.+)$/.exec(line);
    if (!match) throw new Error("Invalid current release checksums.");
    return [match[2], match[1]];
  }));
  const names = artifactNames(pkg, pkg.version);
  if (checksums.size !== 4 || names.some((name) => !checksums.has(name))) throw new Error("All four current release checksums are required.");
  for (const name of names) {
    const file = path.join(current, name);
    assertContained(current, file);
    if (!fs.statSync(file).isFile() || await hashFile(file) !== checksums.get(name)) throw new Error("Current package checksum mismatch: " + name);
  }
  const removed = [], skipped = [];
  for (const entry of fs.readdirSync(deliveryRoot, { withFileTypes: true })) {
    const match = /^素言-v(\d+\.\d+\.\d+)$/.exec(entry.name);
    if (!match || compareVersions(match[1], pkg.version) >= 0) continue;
    const directory = path.join(deliveryRoot, entry.name);
    try {
      assertContained(projectRoot, directory);
      if (!entry.isDirectory()) throw new Error("Not a release directory.");
      const version = match[1], oldNames = new Set([...artifactNames(pkg, version), "SHA256SUMS.txt", "verification.json", "版本说明.txt", "updates/latest.json"]);
      const files = filesIn(directory);
      const prefix = "updates/releases/v" + version + "/";
      if (files.some(({ relative }) => !oldNames.has(relative) && !(relative.startsWith(prefix) && /^(?:installer|portable)\/(?:manifest\.json|SuYan-v[0-9.]+-update-(?:installer|portable)\.zip)$/.test(relative.slice(prefix.length))))) throw new Error("Contains files outside the release artifact allowlist.");
      removeGeneratedTree(directory);
      removed.push({ path: directory, files: files.length, bytes: files.reduce((sum, file) => sum + file.bytes, 0) });
    } catch (error) { skipped.push({ path: directory, reason: error.message }); }
  }
  const escapedProduct = pkg.build.productName.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const flatPattern = new RegExp("^" + escapedProduct + "-(?:Setup|Portable)-(\\d+\\.\\d+\\.\\d+)\\.(?:exe(?:\\.blockmap)?|zip)$");
  for (const entry of fs.readdirSync(releaseRoot, { withFileTypes: true })) {
    const match = flatPattern.exec(entry.name);
    if (!match || compareVersions(match[1], pkg.version) >= 0 || !entry.isFile()) continue;
    const file = path.join(releaseRoot, entry.name);
    assertContained(projectRoot, file);
    const bytes = fs.statSync(file).size;
    fs.unlinkSync(file);
    removed.push({ path: file, files: 1, bytes });
  }
  return { retained: current, removed, skipped, bytes: removed.reduce((sum, entry) => sum + entry.bytes, 0) };
}
module.exports = { retainCurrentRelease, removeBuildDirectory, removeVerificationDirectory };
