const defaults = require("../config/update-release.json");

function resolveUpdateBaseUrl(override = process.env.SUYAN_UPDATE_BASE_URL) {
  const url = new URL(override === undefined ? defaults.manifestBaseUrl : String(override).trim());
  if (url.protocol !== "https:" || url.username || url.password || url.search || url.hash) {
    throw new Error("SUYAN_UPDATE_BASE_URL must be an HTTPS directory without credentials, query or fragment.");
  }
  return url.toString().replace(/\/+$/, "");
}

function resolveUpdateReleaseTarget() {
  const bucket = String(process.env.SUYAN_R2_BUCKET_NAME ?? defaults.bucket).trim();
  const prefix = String(process.env.SUYAN_R2_PREFIX ?? defaults.prefix).trim().replace(/^\/+|\/+$/g, "");
  const baseUrl = resolveUpdateBaseUrl();
  if (!/^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$/.test(bucket) ||
      !prefix.split("/").every((part) => /^[a-z0-9][a-z0-9_-]*$/i.test(part)) ||
      new URL(baseUrl).pathname !== "/" + prefix) {
    throw new Error("The R2 bucket and object prefix must be valid, and the public URL path must match the prefix.");
  }
  return { bucket, prefix, baseUrl };
}

module.exports = { resolveUpdateBaseUrl, resolveUpdateReleaseTarget };
