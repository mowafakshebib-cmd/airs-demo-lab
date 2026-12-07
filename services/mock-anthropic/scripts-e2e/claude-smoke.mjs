// Runs the real Claude Code CLI against the mock Anthropic API. Needs `npm run build` first.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { startMockAnthropic } from "../dist/index.js";

const mock = await startMockAnthropic({ port: 0 });
const home = mkdtempSync(join(tmpdir(), "airs-home-"));
const cfg = mkdtempSync(join(tmpdir(), "airs-cfg-"));
const env = {
  PATH: process.env.PATH,
  HOME: home,
  CLAUDE_CONFIG_DIR: cfg,
  ANTHROPIC_BASE_URL: mock.url,
  ANTHROPIC_API_KEY: "mock-key-not-real",
  ANTHROPIC_MODEL: "claude-haiku-4-5",
  ANTHROPIC_SMALL_FAST_MODEL: "claude-haiku-4-5",
  CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC: "1",
  DISABLE_AUTOUPDATER: "1",
};
const args = ["-p", "Run the mock smoke test", "--output-format", "stream-json", "--verbose",
  "--allowedTools", "Bash(echo mock-ok)", "--model", "claude-haiku-4-5"];

const child = spawn("claude", args, { env, cwd: home, detached: true, stdio: ["ignore", "pipe", "pipe"] });
const killTree = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* already gone */ } };
const timer = setTimeout(() => { console.error("timeout"); killTree(); }, 90_000);

let out = "", err = "";
child.stdout.on("data", (d) => (out += d));
child.stderr.on("data", (d) => (err += d));
const code = await new Promise((r) => child.on("close", r));
clearTimeout(timer);
killTree();
await mock.close();
rmSync(home, { recursive: true, force: true });
rmSync(cfg, { recursive: true, force: true });

try {
  const msgs = out.split("\n").filter(Boolean).map((l) => JSON.parse(l));
  const blocks = msgs.flatMap((m) => (Array.isArray(m.message?.content) ? m.message.content : []));
  assert(blocks.some((b) => b.type === "tool_use" && b.name === "Bash"), "no Bash tool_use");
  assert(blocks.some((b) => b.type === "tool_result" && JSON.stringify(b.content).includes("mock-ok")), "no tool_result with mock-ok");
  const result = msgs.findLast((m) => m.type === "result");
  assert(result && result.is_error === false, "final result missing or is_error");
  console.log("claude-smoke OK");
} catch (e) {
  console.error(e.message, "\nexit:", code, "\nstdout:", out.slice(-2000), "\nstderr:", err.slice(-2000));
  process.exit(1);
}
