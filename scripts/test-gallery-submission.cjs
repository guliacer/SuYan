const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const { test } = require("node:test");
const ts = require("typescript");

class AppError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

function loadSource(relativePath, dependencies = {}) {
  const sourcePath = path.join(__dirname, "..", relativePath);
  const source = fs.readFileSync(sourcePath, "utf8");
  const compiled = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  const exports = {};
  vm.runInNewContext(compiled, {
    exports, Buffer, Blob, FormData, Uint8Array, AbortSignal, Error, Date,
    require(id) {
      if (Object.hasOwn(dependencies, id)) return dependencies[id];
      if (id.startsWith("node:")) return require(id);
      throw new Error("Unexpected dependency: " + id);
    },
  }, { filename: sourcePath, timeout: 2000 });
  return exports;
}

const feedback = loadSource("src/features/library/utils/gallerySubmissionFeedback.ts");
const contract = loadSource("electron/main/library/gallerySubmission.ts", {
  "../../../src/features/library/utils/gallerySubmissionFeedback": feedback,
  "../ipc/errors": { AppError },
});
const parse = contract.parseGallerySubmissionResponse;
const uncertainMessage = "投稿结果暂未确认，请先到画廊查看，避免重复投稿。";
const normalize = value => JSON.parse(JSON.stringify(value));
const receipt = (status, extra = {}) => ({ ok: true, data: { submissionId: "test-work", status, ...extra } });
const successCases = [
  ["ordinary pending", receipt("pending"), "pending"],
  ["actual published", receipt("published"), "published"],
  ["legacy published", receipt("pending", { workStatus: "published" }), "published"],
];

for (const [name, body, expected] of successCases) {
  test("response contract: " + name, () => {
    assert.deepEqual(normalize(parse(201, body)), { submissionId: "test-work", status: expected });
  });
}

for (const [name, body] of [
  ["unknown status", receipt("rejected")],
  ["conflicting published", receipt("published", { workStatus: "pending" })],
  ["undefined published extension", receipt("published", { workStatus: "published" })],
  ["invalid legacy status", receipt("pending", { workStatus: "rejected" })],
  ["empty id", receipt("pending", { submissionId: " " })],
  ["non-string id", receipt("pending", { submissionId: 1 })],
  ["missing status", { ok: true, data: { submissionId: "test-work" } }],
  ["array data", { ok: true, data: [] }],
  ["non-boolean ok", { ok: "true", data: receipt("pending").data }],
  ["conflicting error", { ...receipt("published"), error: { code: "CONTRIBUTOR_REQUIRED" } }],
  ["empty response", null],
]) {
  test("response rejects " + name, () => {
    assert.throws(() => parse(201, body), error => error.code === "GALLERY_RESPONSE_INVALID");
  });
}

test("timeout feedback asks the user to check Gallery before posting again", () => {
  assert.equal(feedback.getGallerySubmissionErrorMessage("GALLERY_TIMEOUT"), uncertainMessage);
});
test("an unresolved reservation uses result-unconfirmed feedback", () => {
  assert.equal(feedback.getGallerySubmissionErrorMessage("GALLERY_SUBMISSION_PENDING"), uncertainMessage);
});

function scenario({ responseStatus = 201, body = receipt("pending"), fetchError, jsonError, accountError } = {}) {
  const files = new Map();
  const guardPath = "/test-only-gallery-guard.json";
  const guardModule = loadSource("electron/main/gallery/gallerySubmissionGuard.ts", {
    "node:fs/promises": {
      async readFile(file) {
        if (!files.has(file)) throw Object.assign(new Error("not found"), { code: "ENOENT" });
        return files.get(file);
      },
    },
    "../library/libraryPaths": { getLibraryDataDir: () => "/test-only" },
    "../library/libraryJsonPersistence": {
      async writeTextFileAtomically(file, text) { files.set(file, text); },
    },
    "../library/gallerySubmission": contract,
  });
  const store = guardModule.createGallerySubmissionGuardStore(guardPath);
  const requests = [];
  const imageBytes = Buffer.from("dedicated-isolated-image-fixture");
  const input = { itemId: "test-only-item", title: "Dedicated test", prompt: "fixture", negativePrompt: "" };
  const client = loadSource("electron/main/gallery/galleryApiClient.ts", {
    "node:fs/promises": {
      async stat() { return { isFile: () => true, size: imageBytes.length }; },
      async readFile() { return imageBytes; },
    },
    electron: { net: { async fetch(url, options) {
      requests.push({ url, options });
      if (fetchError) throw fetchError;
      return { status: responseStatus, async json() {
        if (jsonError) throw jsonError;
        return body;
      } };
    } } },
    sharp: () => ({
      async metadata() { return { width: 32, height: 32, format: "png" }; },
      async toBuffer() { return imageBytes; },
    }),
    "../account/accountService": { async getCurrentGalleryAccessToken() {
      if (accountError) throw accountError;
      return { accessToken: "test-opaque-access-token", userUid: "test-account", isCurrent: () => true };
    } },
    "../appLogger": { logger: { info() {}, warn() {} } },
    "./gallerySubmissionGuard": {
      reserveGallerySubmissionGuard: input => store.reserve(input),
      completeGallerySubmissionGuard: id => store.complete(id),
      releaseGallerySubmissionGuard: id => store.release(id),
    },
    "../ipc/errors": { AppError },
    "../library/libraryStore": { async findLibraryItemById() {
      return { id: input.itemId, imageFileName: "test-only.png", ...input };
    } },
    "../library/mediaPathResolver": { async resolveMediaAbsolutePath() { return "/test-only.png"; } },
    "../library/mediaLookup": { async resolveLibraryMediaPath(name) { return "/test-only/" + name; } },
    "../../../src/features/library/utils/promptImageGroups": { getPromptImageGroupKey: () => "test-group" },
    "../../../src/features/library/utils/promptFilters": { toPromptCardData: item => item },
    "../library/gallerySubmission": contract,
  });
  return {
    submit: () => client.submitCurrentLibraryItemToGallery(input), requests,
    state: () => files.has(guardPath) ? JSON.parse(files.get(guardPath)) : null,
    reopenedGuard: () => guardModule.createGallerySubmissionGuardStore(guardPath),
  };
}

for (const [name, body, expected] of successCases) {
  test("HTTP to main result and persisted duplicate guard: " + name, async () => {
    const s = scenario({ body });
    assert.deepEqual(normalize(await s.submit()), { submissionId: "test-work", status: expected });
    assert.equal(s.requests.length, 1);
    const { url, options } = s.requests[0];
    assert.equal(url, "https://guliacer.ggff.net/api/v1/desktop/submissions");
    assert.equal(options.method, "POST");
    assert.equal(options.headers["X-SuYan-Submission-Status"], "actual");
    assert.equal(options.headers.Authorization, "Bearer " + "test-opaque-access-token");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "error");
    assert.equal(s.state().pending.length, 0);
    assert.equal(s.state().submittedContent.length, 1);
    assert.equal(s.state().recentGroups.length, 1);
    await assert.rejects(s.submit(), error => error.code === "GALLERY_DUPLICATE_SUBMISSION");
    assert.equal(s.requests.length, 1, "duplicate click must not repeat HTTP POST");
    const entry = s.state().submittedContent[0];
    await assert.rejects(s.reopenedGuard().reserve({ accountUid: "test-account", contentFingerprint: "different", groupFingerprint: require("node:crypto").createHash("sha256").update("test-group").digest("hex") }),
      error => error.code === "GALLERY_SUBMISSION_COOLDOWN");
    assert.ok(entry.accountScope.length > 0);
  });
}

for (const [name, options] of [
  ["request timeout", { fetchError: Object.assign(new Error("timed out"), { name: "TimeoutError" }) }],
  ["connection lost after send", { fetchError: new Error("connection reset") }],
  ["non-JSON success", { jsonError: new SyntaxError("HTML instead of JSON") }],
  ["non-JSON failure", { responseStatus: 502, jsonError: new SyntaxError("HTML instead of JSON") }],
  ["body read timeout", { jsonError: Object.assign(new Error("timed out"), { name: "TimeoutError" }) }],
  ["aborted body read", { jsonError: Object.assign(new Error("aborted"), { name: "AbortError" }) }],
  ["invalid success receipt", { body: receipt("published", { workStatus: "pending" }) }],
  ["server failure", { responseStatus: 500, body: { ok: false, error: { code: "INTERNAL_ERROR" } } }],
]) {
  test("uncertain outcome is retained without resubmission: " + name, async () => {
    const s = scenario(options);
    await assert.rejects(s.submit(), error => {
      assert.equal(error.message, uncertainMessage);
      return true;
    });
    assert.equal(s.requests.length, 1);
    assert.equal(s.state().pending.length, 1);
    assert.equal(s.state().submittedContent.length, 0);
    await assert.rejects(s.submit(), error => {
      assert.equal(error.code, "GALLERY_SUBMISSION_PENDING");
      assert.equal(error.message, uncertainMessage);
      return true;
    });
    assert.equal(s.requests.length, 1, "an unresolved duplicate must not send another HTTP request");
  });
}

for (const [name, status, code, expected] of [
  ["not signed in", 401, "AUTH_REQUIRED", "GALLERY_AUTH_REQUIRED"],
  ["no contributor permission", 403, "CONTRIBUTOR_REQUIRED", "GALLERY_CONTRIBUTOR_REQUIRED"],
  ["current permission contract", 403, "PERMISSION_REQUIRED", "GALLERY_CONTRIBUTOR_REQUIRED"],
]) {
  test("explicit permission failure: " + name, async () => {
    const s = scenario({ responseStatus: status, body: { ok: false, error: { code } } });
    await assert.rejects(s.submit(), error => error.code === expected);
    assert.equal(s.requests.length, 1);
    assert.equal(s.state().pending.length, 0);
    assert.equal(s.state().submittedContent.length, 0);
  });
}

test("missing login fails before any upload or reservation", async () => {
  const s = scenario({ accountError: new Error("not signed in") });
  await assert.rejects(s.submit(), error => error.code === "GALLERY_AUTH_REQUIRED");
  assert.equal(s.requests.length, 0);
  assert.equal(s.state(), null);
});
