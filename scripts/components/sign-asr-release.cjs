#!/usr/bin/env node
// 素言语音模型离线包打包签名工具（离线运行；绝不打进 App 包，因其接触私钥）。
// 产物与 electron/main/modules/componentInstaller.ts 的校验逻辑严格对应：
//   manifest.json         —— 被签名的原始字节（客户端逐字节验签，勿再格式化）
//   manifest.json.sig     —— Ed25519 原始签名字节
//   asr-<modelId>-win32-x64.zip —— 模型文件包（zip 根目录即模型文件，无外层目录）
// 用法：
//   node scripts/components/sign-asr-release.cjs sign --model zipformer-14m-int8 --key .secrets/components/ffmpeg-signing.private.pem
//   node scripts/components/sign-asr-release.cjs sign --model zipformer-ctc-zh-int8-2025 --src <已下载模型目录> --key <private.pem>
//   可选：--out <目录>（默认 release-components/asr-<modelId>）、--version <v>（默认 1.0.0）
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const https = require("node:https");

// 需与 electron/main/modules/asr/asrModelCatalog.ts 保持一致（.cjs 运行时无法 require .ts，故此处镜像；改动须同步）。
const PLATFORM = "win32-x64";
const DEFAULT_VERSION = "1.0.0";
const MANIFEST_NAME = "manifest.json";
const SIGNATURE_NAME = "manifest.json.sig";

const MODELS = {
  "zipformer-14m-int8": {
    repo: "csukuangfj/sherpa-onnx-streaming-zipformer-zh-14M-2023-02-23",
    files: [
      { name: "encoder-epoch-99-avg-1.int8.onnx", sha256: "1c556ea57cec304e55ec4b72e52c1cc098bb01476ed7d90f3de939fe126487b1" },
      { name: "decoder-epoch-99-avg-1.int8.onnx", sha256: "22f123bb8cba9b38974b3df18a3f45e7081f4985ebb2e075d9f21f618c468bbf" },
      { name: "joiner-epoch-99-avg-1.int8.onnx", sha256: "a7cf9d82757bdcf786059454495a9ca95e4bd7347f72473fc08d794475c36169" },
      { name: "tokens.txt", sha256: "8b294db9045d6e5f94647f4c1eec1af4da143a75053c399611444b378ff966ac" },
    ],
  },
  "zipformer-ctc-zh-int8-2025": {
    repo: "csukuangfj/sherpa-onnx-zipformer-ctc-zh-int8-2025-07-03",
    files: [
      { name: "model.int8.onnx", sha256: "e291b9c468b651e2697caa09bc684326c3addc6a019e78eb537cfd1a8248ca07" },
      { name: "tokens.txt", sha256: "6fed8c6c248516f38e7faa19404b57413e8ce259f1cbc1fa4aebc86eac32fdfd" },
      { name: "bbpe.model", sha256: "503204e0690eff065e30d0e01898c9ab06d0e6dc376a741eb6846198f95b2f82" },
    ],
  },
};

const MIRROR = "https://hf-mirror.com";

function sha256Hex(buffer) {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

function parseArgs(argv) {
  const args = {};
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (!token.startsWith("--")) continue;
    const key = token.slice(2);
    const next = argv[index + 1];
    if (next === undefined || next.startsWith("--")) {
      args[key] = true;
    } else {
      args[key] = next;
      index += 1;
    }
  }
  return args;
}

function download(url, limitBytes) {
  return new Promise((resolve, reject) => {
    const request = https.get(url, (response) => {
      const status = response.statusCode ?? 0;
      if (status === 301 || status === 302 || status === 307 || status === 308) {
        const location = response.headers.location;
        response.resume();
        if (!location) {
          reject(new Error("重定向缺少 location 头"));
          return;
        }
        // 镜像可能返回相对跳转，需按当前 URL 解析。
        const next = new URL(location, url).toString();
        download(next, limitBytes).then(resolve, reject);
        return;
      }
      if (status !== 200) {
        response.resume();
        reject(new Error(`下载失败：HTTP ${status} ${url}`));
        return;
      }
      const chunks = [];
      let received = 0;
      response.on("data", (chunk) => {
        received += chunk.length;
        if (received > limitBytes) {
          request.destroy();
          reject(new Error(`下载超过体积上限：${url}`));
          return;
        }
        chunks.push(chunk);
      });
      response.on("end", () => resolve(Buffer.concat(chunks)));
      response.on("error", reject);
    });
    request.on("error", reject);
  });
}

/** 解析模型文件：优先 --src 目录，缺失则从 hf-mirror 拉取并校验 SHA-256。 */
async function collectFiles(modelId, srcDir, cacheDir) {
  const model = MODELS[modelId];
  const collected = [];
  for (const file of model.files) {
    let content = null;
    if (srcDir) {
      const localPath = path.join(srcDir, file.name);
      if (!fs.existsSync(localPath)) throw new Error(`--src 目录缺少文件：${file.name}`);
      content = fs.readFileSync(localPath);
    } else {
      const cachePath = path.join(cacheDir, file.name);
      if (fs.existsSync(cachePath) && sha256Hex(fs.readFileSync(cachePath)) === file.sha256) {
        content = fs.readFileSync(cachePath);
      } else {
        const url = `${MIRROR}/${model.repo}/resolve/main/${file.name}`;
        process.stdout.write(`下载 ${file.name} ... `);
        content = await download(url, 1024 * 1024 * 1024);
        console.log(`${(content.length / 1024 / 1024).toFixed(1)} MB`);
        fs.mkdirSync(cacheDir, { recursive: true });
        fs.writeFileSync(cachePath, content);
      }
    }
    const actual = sha256Hex(content);
    if (actual !== file.sha256) {
      throw new Error(`SHA-256 不符：${file.name}\n  期望 ${file.sha256}\n  实际 ${actual}`);
    }
    collected.push({ name: file.name, content });
  }
  return collected;
}

async function buildZip(entries) {
  const JSZip = require("jszip");
  const zip = new JSZip();
  // 大模型文件用 STORE，避免几百 MB 的 DEFLATE 反复占用内存与时间。
  for (const entry of entries) {
    zip.file(entry.name, entry.content, { compression: "STORE" });
  }
  return zip.generateAsync({ type: "nodebuffer", streamFiles: true });
}

async function sign(options) {
  const { modelId, srcDir, privateKeyPath, version, outDir } = options;
  if (!MODELS[modelId]) {
    throw new Error(`未知模型：${modelId}（可选 ${Object.keys(MODELS).join(" / ")}）`);
  }
  if (!privateKeyPath || typeof privateKeyPath !== "string" || !fs.existsSync(privateKeyPath)) {
    throw new Error(`--key 私钥路径无效：${privateKeyPath}`);
  }

  const componentId = `asr-${modelId}`;
  const archiveName = `${componentId}-${PLATFORM}.zip`;
  const files = await collectFiles(modelId, srcDir, path.join(outDir, ".cache"));

  console.log(`打包 ${archiveName} ...`);
  const zipBuffer = await buildZip(files);
  const manifest = {
    componentId,
    version,
    platform: PLATFORM,
    archive: { name: archiveName, sha256: sha256Hex(zipBuffer), size: zipBuffer.length },
    files: files.map((file) => ({ name: file.name, sha256: sha256Hex(file.content), size: file.content.length })),
    createdAt: new Date().toISOString(),
  };
  const manifestBytes = Buffer.from(JSON.stringify(manifest), "utf8");
  const privateKey = crypto.createPrivateKey(fs.readFileSync(privateKeyPath, "utf8"));
  const signature = crypto.sign(null, manifestBytes, privateKey);

  fs.mkdirSync(outDir, { recursive: true });
  const zipPath = path.join(outDir, archiveName);
  const manifestPath = path.join(outDir, MANIFEST_NAME);
  const signaturePath = path.join(outDir, SIGNATURE_NAME);
  fs.writeFileSync(zipPath, zipBuffer);
  fs.writeFileSync(manifestPath, manifestBytes); // 必须写入被签名的原始字节
  fs.writeFileSync(signaturePath, signature);
  return { zipPath, manifestPath, signaturePath, manifest };
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (command === "sign") {
    const modelId = typeof args.model === "string" ? args.model : "zipformer-14m-int8";
    const version = typeof args.version === "string" ? args.version : DEFAULT_VERSION;
    const outDir =
      typeof args.out === "string" ? args.out : path.join(process.cwd(), "release-components", `asr-${modelId}`);
    const result = await sign({
      modelId,
      srcDir: typeof args.src === "string" ? args.src : undefined,
      privateKeyPath: args.key,
      version,
      outDir,
    });
    console.log("已产出并签名语音模型离线包：");
    console.log(`  ${result.zipPath}`);
    console.log(`  ${result.manifestPath}`);
    console.log(`  ${result.signaturePath}`);
    console.log("\n把这三个文件一起上传到网盘目录，用户下载后选三个文件即可离线导入。");
    return;
  }
  console.error(
    "用法：sign --model <zipformer-14m-int8|zipformer-ctc-zh-int8-2025> --key <private.pem> [--src <模型目录>] [--version <v>] [--out <dir>]",
  );
  process.exitCode = 1;
}

module.exports = { sign, sha256Hex, buildZip, MODELS, PLATFORM, DEFAULT_VERSION };

if (require.main === module) {
  main().catch((error) => {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;
  });
}
