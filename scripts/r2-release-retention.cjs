const crypto = require("node:crypto");
const { verify: verifyEnvelope } = require("./generate-update-release.cjs");

const channels = ["installer", "portable"];
const hashPattern = /^[a-f0-9]{64}$/i;
const versionPattern = /^\d+\.\d+\.\d+$/;
const sha256 = (value) => crypto.createHash("sha256").update(value).digest("hex");

function xmlText(value) {
  return value.replace(/&(?:amp|lt|gt|quot|apos|#\d+|#x[\da-f]+);|&/gi, (entity) => {
    const named = { "&amp;": "&", "&lt;": "<", "&gt;": ">", "&quot;": '"', "&apos;": "'" };
    if (Object.hasOwn(named, entity)) return named[entity];
    if (/^&#(?:\d+|x[\da-f]+);$/i.test(entity)) {
      return String.fromCodePoint(entity[2].toLowerCase() === "x" ? parseInt(entity.slice(3, -1), 16) : Number(entity.slice(2, -1)));
    }
    throw new Error("Invalid XML entity in R2 object listing.");
  });
}
function xmlField(xml, name, required = true) {
  const matches = [...xml.matchAll(new RegExp("<" + name + ">([\\s\\S]*?)</" + name + ">", "g"))];
  if (matches.length !== 1) {
    if (!required && matches.length === 0) return undefined;
    throw new Error("Invalid or missing R2 listing field: " + name);
  }
  return xmlText(matches[0][1]);
}
function parseObjectList(body) {
  const xml = body.toString("utf8");
  if (!/^\s*(?:<\?xml[^?]*\?>\s*)?<ListBucketResult(?:\s[^>]*)?>[\s\S]*<\/ListBucketResult>\s*$/.test(xml)) {
    throw new Error("R2 did not return a complete ListObjectsV2 result.");
  }
  const blocks = [...xml.matchAll(/<Contents>([\s\S]*?)<\/Contents>/g)];
  if ((xml.match(/<Contents>/g) ?? []).length !== blocks.length) throw new Error("Incomplete R2 object entries.");
  const header = xml.replace(/<Contents>[\s\S]*?<\/Contents>/g, "");
  if (xmlField(header, "EncodingType") !== "url" || Number(xmlField(header, "KeyCount")) !== blocks.length) {
    throw new Error("R2 listing encoding or object count is invalid.");
  }
  const objects = blocks.map(([, block]) => {
    const key = decodeURIComponent(xmlField(block, "Key"));
    const size = xmlField(block, "Size");
    const bytes = Number(size);
    if (!key || !/^\d+$/.test(size) || !Number.isSafeInteger(bytes)) throw new Error("Invalid R2 object key or size.");
    return { key, bytes };
  });
  const truncated = xmlField(header, "IsTruncated");
  if (!["true", "false"].includes(truncated)) throw new Error("R2 listing truncation flag is invalid.");
  const nextToken = xmlField(header, "NextContinuationToken", truncated === "true");
  if (truncated === "true" && !nextToken) throw new Error("R2 listing continuation token is empty.");
  return { objects, nextToken: truncated === "true" ? nextToken : undefined };
}
async function listObjects({ credentials, target, requestR2 }) {
  const objects = [], tokens = new Set(), keys = new Set();
  let nextToken;
  do {
    const query = { "list-type": "2", "encoding-type": "url", "max-keys": "1000", prefix: target.prefix + "/" };
    if (nextToken) query["continuation-token"] = nextToken;
    const result = await requestR2(credentials, "GET", "", undefined, undefined, query);
    if (result.status !== 200) throw new Error("Could not list R2 release objects (HTTP " + result.status + ").");
    const page = parseObjectList(result.body);
    for (const object of page.objects) {
      if (!object.key.startsWith(target.prefix + "/") || keys.has(object.key)) throw new Error("R2 listing contains an unexpected or duplicate object.");
      keys.add(object.key);
      objects.push(object);
    }
    nextToken = page.nextToken;
    if (nextToken && tokens.has(nextToken)) throw new Error("R2 listing repeated a continuation token.");
    if (nextToken) tokens.add(nextToken);
  } while (nextToken);
  return objects;
}
function relativeUrl(value, base) {
  const url = new URL(value);
  if (url.username || url.password || url.search || url.hash || !url.href.startsWith(base + "/")) {
    throw new Error("An active release URL is outside the configured R2 directory.");
  }
  const parts = url.href.slice(base.length + 1).split("/").map(decodeURIComponent);
  if (parts.some((part) => !part || part === "." || part === ".." || /[\\/:]/.test(part))) throw new Error("Invalid active release object path.");
  return parts.join("/");
}
function verifyHead(result, artifact) {
  if (result.status !== 200 || Number(result.headers["content-length"]) !== artifact.bytes || result.headers["x-amz-meta-sha256"] !== artifact.sha256) {
    throw new Error("Active R2 object failed size/SHA-256 metadata verification: " + artifact.key);
  }
}
async function loadActiveRelease(options) {
  const { credentials, target, requestR2, verifyPublic } = options;
  const latestKey = target.prefix + "/latest.json";
  const response = await requestR2(credentials, "GET", latestKey);
  if (response.status !== 200) throw new Error("Cannot verify active latest.json (HTTP " + response.status + ").");
  const index = verifyEnvelope(response.body);
  if (index.schemaVersion !== 1 || index.product !== "suyan" || !versionPattern.test(index.version) ||
      Object.keys(index.channels || {}).sort().join("/") !== channels.join("/")) throw new Error("The active release index is invalid.");
  const keep = new Map();
  function register(relative, bytes, hash) {
    const key = target.prefix + "/" + relative;
    const existing = keep.get(key);
    if (!Number.isSafeInteger(bytes) || bytes <= 0 || !hashPattern.test(hash || "") ||
        existing && (existing.bytes !== bytes || existing.sha256 !== hash.toLowerCase())) throw new Error("Active release object metadata is invalid: " + relative);
    keep.set(key, { key, relative, bytes, sha256: hash.toLowerCase() });
  }
  register("latest.json", response.body.length, sha256(response.body));
  for (const channel of channels) {
    const relative = "releases/v" + index.version + "/" + channel + "/manifest.json";
    const ref = index.channels[channel];
    if (!ref || relativeUrl(ref.manifestUrl, target.baseUrl) !== relative || !hashPattern.test(ref.manifestSha256 || "")) throw new Error("Invalid active channel reference: " + channel);
    const manifestResponse = await requestR2(credentials, "GET", target.prefix + "/" + relative);
    if (manifestResponse.status !== 200 || sha256(manifestResponse.body) !== ref.manifestSha256.toLowerCase()) throw new Error("Active channel manifest hash verification failed: " + channel);
    const manifest = verifyEnvelope(manifestResponse.body);
    if (manifest.schemaVersion !== 1 || manifest.product !== "suyan" || manifest.channel !== channel || manifest.version !== index.version) throw new Error("Active channel manifest identity mismatch.");
    if (manifest.updateMethod !== "manual-full" || (manifest.patches?.length ?? 0) !== 0 || (manifest.binaryPatches?.length ?? 0) !== 0) {
      throw new Error("R2 retention requires an activated manual-full release; legacy incremental releases may still depend on older versions. Publish and verify the new complete packages before pruning.");
    }
    if (!Array.isArray(manifest.downloads) || manifest.downloads.length !== 2) throw new Error("The active release must contain both dependency-free packages.");
    register(relative, manifestResponse.body.length, ref.manifestSha256);
    const seen = new Set();
    for (const entry of manifest.downloads) {
      if (!entry || entry.edition !== "lite" || !channels.includes(entry.kind) || entry.id !== entry.edition + "-" + entry.kind || seen.has(entry.id)) throw new Error("Invalid active complete package option.");
      seen.add(entry.id);
      const name = "素言-v" + index.version + "-" + (entry.kind === "installer" ? "安装版" : "便携版") + (entry.kind === "installer" ? ".exe" : ".zip");
      const packageRelative = "releases/v" + index.version + "/packages/" + name;
      if (entry.fileName !== name || relativeUrl(entry.url, target.baseUrl) !== packageRelative) throw new Error("Invalid active complete package URL.");
      register(packageRelative, entry.bytes, entry.sha256);
    }
  }
  // Version-independent dependency address manifest: must exist, be valid JSON, and stay publicly readable.
  // Its content is allowed to change without a release, so verify shape rather than pinning a hash.
  const depRelative = "dependency-sources.json";
  const depResponse = await requestR2(credentials, "GET", target.prefix + "/" + depRelative);
  if (depResponse.status !== 200) throw new Error("The dependency address manifest is missing from R2.");
  let depPayload;
  try { depPayload = JSON.parse(depResponse.body.toString("utf8")); } catch { throw new Error("The dependency address manifest is not valid JSON."); }
  if (!depPayload || depPayload.schemaVersion !== 1 || depPayload.product !== "suyan" ||
      !depPayload.sources || typeof depPayload.sources.quark?.url !== "string" || typeof depPayload.sources.baidu?.url !== "string") {
    throw new Error("The dependency address manifest has an invalid shape.");
  }
  const depArtifact = { key: target.prefix + "/" + depRelative, relative: depRelative, bytes: depResponse.body.length, sha256: sha256(depResponse.body) };
  keep.set(depArtifact.key, depArtifact);
  if (keep.size !== 6) throw new Error("Expected latest.json, two channel manifests, two complete packages and the dependency address manifest.");
  for (const artifact of keep.values()) {
    verifyHead(await requestR2(credentials, "HEAD", artifact.key), artifact);
    if (artifact.relative.endsWith(".json")) await verifyPublic(new URL(artifact.relative, target.baseUrl + "/"), artifact);
  }
  return { version: index.version, latestSha256: sha256(response.body), keep };
}
function compareVersions(a, b) {
  const first = a.split(".").map(Number), second = b.split(".").map(Number);
  return first.map((part, index) => part - second[index]).find(Boolean) ?? 0;
}
function planRetention(objects, active, target) {
  const remove = [], unrelated = [], found = new Set();
  for (const object of objects) {
    if (!object.key.startsWith(target.prefix + "/")) throw new Error("Retention object is outside the configured R2 directory.");
    const kept = active.keep.get(object.key);
    if (kept) {
      if (kept.bytes !== object.bytes) throw new Error("Active R2 object changed during listing: " + object.key);
      found.add(object.key);
      continue;
    }
    const relative = object.key.slice(target.prefix.length + 1);
    const release = /^releases\/v(\d+\.\d+\.\d+)\//.exec(relative);
    if (release && compareVersions(release[1], active.version) > 0) throw new Error("A newer staged release exists: v" + release[1] + ". Finish that publication before pruning; use a separate qa-* directory for test uploads.");
    if (release || /^qa-[a-z0-9][a-z0-9_-]*(?:\/|$)/i.test(relative)) remove.push(object);
    else if (relative.startsWith("releases/")) throw new Error("Unrecognized release object requires inspection: " + object.key);
    else unrelated.push(object);
  }
  if (found.size !== active.keep.size) throw new Error("An active release object is missing from the R2 listing.");
  return { remove, unrelated };
}
async function assertActiveUnchanged(options, active) {
  const current = await options.requestR2(options.credentials, "GET", options.target.prefix + "/latest.json");
  if (current.status !== 200 || sha256(current.body) !== active.latestSha256) throw new Error("Active latest.json changed during R2 retention; cleanup stopped.");
}
async function checkR2Retention(options, expectedSha256) {
  const active = await loadActiveRelease(options);
  if (expectedSha256 && active.latestSha256 !== expectedSha256) throw new Error("Active release changed before the R2 retention self-check.");
  const plan = planRetention(await listObjects(options), active, options.target);
  await assertActiveUnchanged(options, active);
  if (plan.remove.length) throw new Error("R2 retention self-check failed: " + plan.remove.length + " old release/QA objects remain (" + plan.remove.reduce((sum, object) => sum + object.bytes, 0) + " bytes). Run pnpm updates:prune-r2 and repeat the self-check.");
  return { version: active.version, retainedObjects: active.keep.size, oldReleaseObjects: 0, qaObjects: 0, unrelatedObjects: plan.unrelated.length };
}
async function retainLatestR2Release(options, expectedSha256) {
  const active = await loadActiveRelease(options);
  if (expectedSha256 && active.latestSha256 !== expectedSha256) throw new Error("Active release changed before R2 cleanup.");
  const plan = planRetention(await listObjects(options), active, options.target);
  let removedBytes = 0;
  for (const object of plan.remove) {
    await assertActiveUnchanged(options, active);
    const result = await options.requestR2(options.credentials, "DELETE", object.key);
    if (result.status !== 204) throw new Error("R2 cleanup failed (HTTP " + result.status + "): " + object.key + ". Publication is incomplete; rerun pnpm updates:prune-r2.");
    removedBytes += object.bytes;
  }
  const verified = await checkR2Retention(options, active.latestSha256);
  return { ...verified, removedObjects: plan.remove.length, removedBytes };
}

module.exports = { parseObjectList, listObjects, loadActiveRelease, planRetention, checkR2Retention, retainLatestR2Release };
