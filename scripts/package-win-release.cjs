const path = require("node:path");
const { spawnSync } = require("node:child_process");
const projectRoot = path.resolve(__dirname, "..");
const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";

function main({ spawn = spawnSync, env = process.env } = {}) {
  for (const script of ["check-release-experience.cjs", "check-release-notes.cjs"]) {
    const result = spawn(process.execPath, [path.join(__dirname, script)], { cwd: projectRoot, env, stdio: "inherit", windowsHide: true });
    if (result.error || result.status !== 0) throw result.error || new Error("发布前质检失败，已中止打包：" + script);
  }
  const result = spawn(packageManager, ["package:win"], {
    cwd: projectRoot,
    env: { ...env, SUYAN_PUBLISH_RELEASE: "1" },
    shell: process.platform === "win32",
    stdio: "inherit",
    windowsHide: true,
  });
  if (result.error) throw result.error;
  return result.status ?? 1;
}
module.exports = { main };
if (require.main === module) {
  try { process.exitCode = main(); }
  catch (error) { console.error("无法完成发布打包：" + error.message); process.exitCode = 1; }
}
