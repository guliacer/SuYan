const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const ts = require("typescript");
const sourcePath = path.join(__dirname, "..", "electron", "main", "library", "gallerySubmission.ts");
const source = fs.readFileSync(sourcePath, "utf8");
const compiled = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 } }).outputText;
const compiledExports = {};
class AppError extends Error { constructor(code, message) { super(message); this.code = code; } }
const feedback = { getGallerySubmissionErrorMessage: (code) => code };
vm.runInNewContext(compiled, { exports: compiledExports, require: (id) => id.endsWith("gallerySubmissionFeedback") ? feedback : { AppError } }, { filename: sourcePath, timeout: 2000 });
const parse = compiledExports.parseGallerySubmissionResponse;
assert.deepEqual(JSON.parse(JSON.stringify(parse(201, { ok: true, data: { submissionId: "pending-id", status: "pending" } }))), { submissionId: "pending-id", status: "pending" });
assert.deepEqual(JSON.parse(JSON.stringify(parse(201, { ok: true, data: { submissionId: "published-id", status: "published" } }))), { submissionId: "published-id", status: "published" });
assert.deepEqual(JSON.parse(JSON.stringify(parse(201, { ok: true, data: { submissionId: "legacy-id", status: "pending", workStatus: "published" } }))), { submissionId: "legacy-id", status: "published" });
for (const data of [
  { submissionId: "bad-id", status: "rejected" },
  { submissionId: "bad-id", status: "published", workStatus: "pending" },
  { submissionId: "bad-id", status: "pending", workStatus: "rejected" },
  { submissionId: "", status: "pending" },
]) assert.throws(() => parse(201, { ok: true, data }), (error) => error.code === "GALLERY_RESPONSE_INVALID");
console.log("Gallery response contract passed: pending, published, legacy receipt and invalid-state rejection.");
