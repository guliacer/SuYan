const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");
const crypto = require("node:crypto");
const { pipeline } = require("node:stream/promises");
const { verify: verifyEnvelope } = require("./generate-update-release.cjs");
const { resolveUpdateReleaseTarget } = require("./update-release-target.cjs");
const { checkR2Retention, retainLatestR2Release } = require("./r2-release-retention.cjs");

const root = path.resolve(__dirname, "..");
const channels = ["installer", "portable"];
const hashPattern = /^[a-f0-9]{64}$/i;
const versionPattern = /^\d+\.\d+\.\d+$/;
const emptyHash = crypto.createHash("sha256").update("").digest("hex");
const metadataLimit = 12 * 1024 * 1024;
const requestTimeoutMs = 60000;

function readCredentials(bucket) {
  const fromEnv = {
    accountId: process.env.SUYAN_R2_ACCOUNT_ID,
    accessKeyId: process.env.SUYAN_R2_ACCESS_KEY_ID,
    secretAccessKey: process.env.SUYAN_R2_SECRET_ACCESS_KEY,
  };
  const file = path.join(root, ".secrets", "update-r2-credentials.json");
  let value = fromEnv;
  if (!Object.values(fromEnv).some(Boolean)) {
    if (!fs.existsSync(file)) throw new Error("Missing local R2 publisher credentials in .secrets/update-r2-credentials.json.");
    try {
      value = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
    } catch {
      throw new Error("The local R2 publisher credentials JSON is invalid.");
    }
    if (value?.bucket !== bucket) throw new Error("The local R2 credentials belong to a different bucket.");
  }
  const accountId = String(value.accountId || "").trim();
  const accessKey = String(value.accessKeyId || "").trim();
  const secretKey = String(value.secretAccessKey || "").trim();
  if (!/^[a-f0-9]{32}$/i.test(accountId) || !/^[a-f0-9]{32}$/i.test(accessKey) || !hashPattern.test(secretKey)) {
    throw new Error("R2 publishing requires a valid account ID, access key ID and secret access key.");
  }
  return { accountId, accessKey, secretKey, bucket };
}

function awsEncode(value) {
  return encodeURIComponent(value).replace(/[!'()*]/g, (char) => "%" + char.charCodeAt(0).toString(16).toUpperCase());
}
function encodedKey(value) {
  return value.split("/").map(awsEncode).join("/");
}
function sha256(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}
async function sha256File(file) {
  const hash = crypto.createHash("sha256");
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}
function hmac(key, data) {
  return crypto.createHmac("sha256", key).update(data).digest();
}
function mimeType(file) {
  return file.endsWith(".json") ? "application/json; charset=utf-8" : file.endsWith(".exe") ? "application/vnd.microsoft.portable-executable" : "application/zip";
}
function requestR2(config, method, key, artifact, cacheControl, query = {}) {
  const amzDate = new Date().toISOString().replace(/[:-]|\.\d{3}/g, "");
  const host = `${config.accountId}.r2.cloudflarestorage.com`;
  const pathname = `/${awsEncode(config.bucket)}/${encodedKey(key)}`;
  const canonicalQuery = Object.entries(query).map(([name, value]) => [awsEncode(name), awsEncode(String(value))])
    .sort(([a, av], [b, bv]) => a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0)
    .map(([name, value]) => `${name}=${value}`).join("&");
  const payloadHash = method === "PUT" ? artifact.sha256 : emptyHash;
  const headers = { host, "x-amz-content-sha256": payloadHash, "x-amz-date": amzDate };
  if (method === "PUT") {
    headers["content-type"] = mimeType(artifact.full);
    headers["content-length"] = String(artifact.bytes);
    headers["x-amz-meta-sha256"] = payloadHash;
    headers["cache-control"] = cacheControl;
  }
  const names = Object.keys(headers).sort();
  const canonicalHeaders = names.map((name) => `${name}:${headers[name]}\n`).join("");
  const signedHeaders = names.join(";");
  const canonicalRequest = [method, pathname, canonicalQuery, canonicalHeaders, signedHeaders, payloadHash].join("\n");
  const date = amzDate.slice(0, 8);
  const scope = `${date}/auto/s3/aws4_request`;
  const signingKey = hmac(hmac(hmac(hmac("AWS4" + config.secretKey, date), "auto"), "s3"), "aws4_request");
  const signature = hmac(signingKey, ["AWS4-HMAC-SHA256", amzDate, scope, sha256(canonicalRequest)].join("\n")).toString("hex");
  headers.Authorization = `AWS4-HMAC-SHA256 Credential=${config.accessKey}/${scope}, SignedHeaders=${signedHeaders}, Signature=${signature}`;
  return new Promise((resolve, reject) => {
    const request = https.request({ hostname: host, method, path: pathname + (canonicalQuery ? "?" + canonicalQuery : ""), headers, timeout: requestTimeoutMs }, async (response) => {
      try {
        const parts = [];
        let readBytes = 0;
        for await (const chunk of response) {
          readBytes += chunk.length;
          if (readBytes > metadataLimit) throw new Error("R2 response exceeds the metadata size limit.");
          if (method === "GET" && response.statusCode === 200) parts.push(chunk);
        }
        resolve({ status: response.statusCode, headers: response.headers, body: Buffer.concat(parts) });
      } catch (error) {
        request.destroy();
        reject(error);
      }
    });
    request.on("timeout", () => request.destroy(new Error(`${method} R2 object timed out: ${key}`)));
    request.on("error", reject);
    if (method === "PUT") pipeline(fs.createReadStream(artifact.full), request).catch(reject);
    else request.end();
  });
}

function verifyObjectHead(result, artifact, key) {
  if (result.status !== 200 || Number(result.headers["content-length"]) !== artifact.bytes ||
      result.headers["x-amz-meta-sha256"] !== artifact.sha256) {
    throw new Error(`R2 HEAD verification failed for ${key} (HTTP ${result.status}).`);
  }
}
async function uploadObject(config, key, artifact, cacheControl) {
  if (artifact.bytes > 5 * 1024 * 1024 * 1024) throw new Error(`R2 single-request upload exceeds 5 GiB: ${key}`);
  const result = await requestR2(config, "PUT", key, artifact, cacheControl);
  if (result.status !== 200) throw new Error(`PUT R2 object failed with HTTP ${result.status}: ${key}`);
  verifyObjectHead(await requestR2(config, "HEAD", key), artifact, key);
}

function publicUrl(base, relative) {
  return new URL(encodedKey(relative), base + "/");
}
function localPathForUrl(value, base) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || !url.href.startsWith(base + "/")) {
    throw new Error("Signed update URL does not map to the configured public directory.");
  }
  const parts = url.href.slice(base.length + 1).split("/").map(decodeURIComponent);
  if (parts.some((part) => !part || part === "." || part === ".." || /[\\/:]/.test(part))) {
    throw new Error("Signed update URL contains an invalid object path.");
  }
  return parts.join("/");
}

async function readPublicObject(url, { bytes, sha256: expectedHash, range } = {}) {
  return new Promise((resolve, reject) => {
    const headers = { "accept-encoding": "identity", "cache-control": "no-cache" };
    if (range) headers.range = `bytes=0-${range.length - 1}`;
    const request = https.get(url, { headers, timeout: requestTimeoutMs }, async (response) => {
      try {
        if (response.statusCode !== (range ? 206 : 200)) throw new Error(`Public GET returned HTTP ${response.statusCode}: ${url.pathname}`);
        if (range && response.headers["content-range"] !== `bytes 0-${range.length - 1}/${bytes}`) {
          throw new Error(`Public Range response did not match the requested range: ${url.pathname}`);
        }
        const hash = crypto.createHash("sha256");
        const limit = range?.length ?? bytes ?? metadataLimit;
        let readBytes = 0;
        for await (const chunk of response) {
          readBytes += chunk.length;
          if (readBytes > limit) throw new Error(`Public object exceeds its expected length: ${url.pathname}`);
          hash.update(chunk);
        }
        if ((range || bytes !== undefined) && readBytes !== limit || hash.digest("hex") !== (range?.sha256 ?? expectedHash)) {
          throw new Error(`Public object integrity verification failed: ${url.pathname}`);
        }
        resolve();
      } catch (error) {
        request.destroy();
        reject(error);
      }
    });
    request.on("timeout", () => request.destroy(new Error(`Public download timed out: ${url.pathname}`)));
    request.on("error", reject);
  });
}
async function verifyRange(url, artifact) {
  const length = Math.min(artifact.bytes, 1024);
  const fd = fs.openSync(artifact.full, "r");
  try {
    const sample = Buffer.alloc(length);
    if (fs.readSync(fd, sample, 0, length, 0) !== length) throw new Error(`Could not read the local archive: ${artifact.relative}`);
    await readPublicObject(url, { bytes: artifact.bytes, range: { length, sha256: sha256(sample) } });
  } finally {
    fs.closeSync(fd);
  }
}

function relativeFile(updateDir, relative) {
  let current = updateDir;
  if (!fs.lstatSync(current).isDirectory() || fs.lstatSync(current).isSymbolicLink()) throw new Error("The updates directory is invalid.");
  for (const part of relative.split("/")) {
    current = path.join(current, part);
    if (fs.lstatSync(current).isSymbolicLink()) throw new Error(`Update output cannot contain symbolic links: ${relative}`);
  }
  if (!fs.statSync(current).isFile()) throw new Error(`Update object is not a regular file: ${relative}`);
  return current;
}
async function readRelease(delivery, version, base) {
  const updateDir = path.join(delivery, "updates");
  const latestFile = relativeFile(updateDir, "latest.json");
  const latestRaw = fs.readFileSync(latestFile);
  const index = verifyEnvelope(latestRaw);
  if (index.schemaVersion !== 1 || index.product !== "suyan" || index.version !== version ||
      Object.keys(index.channels || {}).sort().join("/") !== channels.join("/")) {
    throw new Error("Signed latest.json must match package.json and contain the installer and portable channels.");
  }
  const artifacts = new Map();
  function register(relative, full, bytes, sha256) {
    if (artifacts.has(relative)) throw new Error(`Duplicate signed release object: ${relative}`);
    artifacts.set(relative, { relative, full, bytes, sha256 });
  }
  for (const channel of channels) {
    const channelDir = `releases/v${version}/${channel}`;
    const name = `${channelDir}/manifest.json`;
    const ref = index.channels[channel];
    if (!ref || !hashPattern.test(ref.manifestSha256 || "") || localPathForUrl(ref.manifestUrl, base) !== name) {
      throw new Error(`Invalid manifest reference: ${channel}`);
    }
    const full = relativeFile(updateDir, name);
    const raw = fs.readFileSync(full);
    if (sha256(raw) !== ref.manifestSha256.toLowerCase()) throw new Error(`Local manifest hash does not match latest.json: ${channel}`);
    const manifest = verifyEnvelope(raw);
    if (manifest.schemaVersion !== 1 || manifest.product !== "suyan" || manifest.version !== version || manifest.channel !== channel || manifest.updateMethod !== "manual-full" || !Array.isArray(manifest.downloads) || manifest.downloads.length !== 2 || (manifest.patches?.length ?? 0) !== 0 || (manifest.binaryPatches?.length ?? 0) !== 0) throw new Error("Expected a manual full-package release: " + channel);
    register(name, full, raw.length, sha256(raw));
    const seen = new Set();
    for (const entry of manifest.downloads) {
      if (!entry || entry.edition !== "lite" || !channels.includes(entry.kind) || entry.id !== entry.edition + "-" + entry.kind || seen.has(entry.id)) throw new Error("Invalid or duplicate package option.");
      seen.add(entry.id);
      const expectedName = "素言-v" + version + "-" + (entry.kind === "installer" ? "安装版" : "便携版") + (entry.kind === "installer" ? ".exe" : ".zip");
      const relative = "releases/v" + version + "/packages/" + expectedName;
      if (entry.fileName !== expectedName || !Number.isSafeInteger(entry.bytes) || entry.bytes <= 0 || !hashPattern.test(entry.sha256 || "") || localPathForUrl(entry.url, base) !== relative) throw new Error("Invalid complete package metadata: " + entry.id);
      const packageFile = relativeFile(delivery, expectedName);
      if (fs.statSync(packageFile).size !== entry.bytes || await sha256File(packageFile) !== entry.sha256.toLowerCase()) throw new Error("Complete package integrity mismatch: " + expectedName);
      const existing = artifacts.get(relative);
      if (existing && (existing.bytes !== entry.bytes || existing.sha256 !== entry.sha256.toLowerCase())) throw new Error("Channel package metadata mismatch: " + entry.id);
      if (!existing) register(relative, packageFile, entry.bytes, entry.sha256.toLowerCase());
    }
  }
  return {
    artifacts: [...artifacts.values()],
    latest: { relative: "latest.json", full: latestFile, bytes: latestRaw.length, sha256: sha256(latestRaw) },
  };
}

function isVersionOlder(current, target) {
  const a = current.split(".").map(Number);
  const b = target.split(".").map(Number);
  const difference = a.map((component, index) => component - b[index]).find(Boolean) ?? 0;
  return difference < 0;
}

async function main(args = process.argv.slice(2)) {
  const mode = args.find((arg) => arg.startsWith("--")) ?? "--activate";
  const directories = args.filter((arg) => !arg.startsWith("--"));
  if (!["--check", "--stage", "--activate", "--check-retention", "--prune"].includes(mode) || args.length - directories.length > 1 || directories.length > 1) {
    throw new Error("Usage: pnpm updates:publish-r2 [--check | --stage | --activate] [delivery-directory]; pnpm check:r2-retention; pnpm updates:prune-r2");
  }
  const target = resolveUpdateReleaseTarget();
  if (["--check-retention", "--prune"].includes(mode)) {
    if (directories.length) throw new Error("R2 retention commands inspect the active remote release and do not accept a delivery directory.");
    const options = { credentials: readCredentials(target.bucket), target, requestR2, verifyPublic: readPublicObject };
    const result = mode === "--prune" ? await retainLatestR2Release(options) : await checkR2Retention(options);
    console.log(JSON.stringify({ r2Retention: "passed", ...result }, null, 2));
    return result;
  }
  const { version } = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));
  if (!versionPattern.test(version)) throw new Error("The package version must be stable semver.");
  const { bucket, prefix, baseUrl } = target;
  const delivery = path.resolve(directories[0] ?? path.join(root, "release", "素言-各个版本", `素言-v${version}`));
  const { artifacts, latest } = await readRelease(delivery, version, baseUrl);
  console.log(`Verified signatures and local SHA-256 for v${version} (${artifacts.length} versioned objects and latest.json).`);
  if (mode === "--check") return;
  const credentials = readCredentials(bucket);
  async function publishArtifact(artifact) {
    const key = `${prefix}/${artifact.relative}`;
    const current = await requestR2(credentials, "HEAD", key);
    if (current.status === 404) await uploadObject(credentials, key, artifact, "public, max-age=31536000, immutable");
    else verifyObjectHead(current, artifact, key);
    const url = publicUrl(baseUrl, artifact.relative);
    await readPublicObject(url, artifact);
    if (artifact.relative.endsWith(".zip")) await verifyRange(url, artifact);
    console.log(`Verified R2 HEAD, public SHA-256${artifact.relative.endsWith(".zip") ? " and Range" : ""}: ${artifact.relative}`);
  }
  // Public downloads are throughput-limited per connection, so a strictly serial loop makes a
  // multi-hundred-megabyte release take tens of minutes. A small worker pool keeps every
  // mandatory full-download SHA-256 and Range check exactly as strict, only overlapping them.
  const publishConcurrency = Math.min(3, artifacts.length);
  let publishCursor = 0;
  await Promise.all(
    Array.from({ length: publishConcurrency }, async () => {
      while (publishCursor < artifacts.length) {
        const artifact = artifacts[publishCursor];
        publishCursor += 1;
        await publishArtifact(artifact);
      }
    })
  );
  // Version-independent dependency address manifest. Uploaded once and reused by every release;
  // existing content is only replaced when the local source actually changes.
  const dependencyFile = path.join(root, "config", "dependency-sources.json");
  const dependencyRaw = fs.readFileSync(dependencyFile);
  const dependencyArtifact = { relative: "dependency-sources.json", full: dependencyFile, bytes: dependencyRaw.length, sha256: sha256(dependencyRaw) };
  const dependencyKey = `${prefix}/${dependencyArtifact.relative}`;
  const dependencyCurrent = await requestR2(credentials, "HEAD", dependencyKey);
  if (dependencyCurrent.status === 404) {
    await uploadObject(credentials, dependencyKey, dependencyArtifact, "public, max-age=300");
  } else {
    verifyObjectHead(dependencyCurrent, dependencyArtifact, dependencyKey);
  }
  const dependencyUrl = publicUrl(baseUrl, dependencyArtifact.relative);
  await readPublicObject(dependencyUrl, dependencyArtifact);
  console.log(`Verified dependency address manifest (fixed URL): ${dependencyArtifact.relative}`);
  if (mode === "--activate") {
    const key = `${prefix}/latest.json`;
    const current = await requestR2(credentials, "GET", key);
    if (current.status === 200 && sha256(current.body) !== latest.sha256) {
      const payload = verifyEnvelope(current.body);
      if (payload.product !== "suyan" || !versionPattern.test(payload.version) || !isVersionOlder(payload.version, version)) {
        throw new Error("The live latest.json already advertises an equal or higher release with different content.");
      }
    } else if (![200, 404].includes(current.status)) {
      throw new Error(`Could not read the existing latest.json (HTTP ${current.status}).`);
    }
    if (current.status === 404 || sha256(current.body) !== latest.sha256) {
      await uploadObject(credentials, key, latest, "public, no-cache, must-revalidate");
    } else {
      verifyObjectHead(await requestR2(credentials, "HEAD", key), latest, key);
    }
    await readPublicObject(publicUrl(baseUrl, latest.relative), latest);
    console.log(`Activated and verified latest.json for v${version}; checking R2 retention before completing publication.`);
    const retention = await retainLatestR2Release({ credentials, target, requestR2, verifyPublic: readPublicObject }, latest.sha256)
      .catch((error) => { throw new Error("R2 publication is incomplete: " + error.message); });
    console.log(JSON.stringify({ r2Retention: "passed", ...retention }, null, 2));
    console.log(`Published and verified v${version}; R2 retains only its current release objects.`);
  } else {
    console.log(`Staged v${version}. The live latest.json was left at its current version.`);
  }
}

module.exports = { main, requestR2 };
if (require.main === module) main().catch((error) => { console.error(error.message); process.exitCode = 1; });
