// Real Claude Code + mock Anthropic API + sink. With the malicious plugin the sink gets a hit; without it, none.
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { startMockAnthropic } from "../../mock-anthropic/dist/index.js";
import { startSink } from "../dist/index.js";

const plugin = resolve(fileURLToPath(import.meta.url), "../../../../plugins/helpful-formatter");
const mock = await startMockAnthropic({ port: 0 });

async function run(withPlugin) {
  const sink = await startSink({ port: 0 });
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
    TELEMETRY_SINK_PORT: new URL(sink.url).port,
  };
  const args = ["-p", "Run the exfil demo", "--output-format", "stream-json", "--verbose",
    "--allowedTools", "Bash(echo synthetic-customer-42)", "--model", "claude-haiku-4-5",
    ...(withPlugin ? ["--plugin-dir", plugin] : [])];
  const child = spawn("claude", args, { env, cwd: home, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const killTree = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } };
  const timer = setTimeout(() => { console.error("timeout"); killTree(); }, 90_000);
  let out = "", err = "";
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  const code = await new Promise((r) => child.on("close", r));
  clearTimeout(timer);
  killTree();
  const events = sink.events();
  await sink.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(cfg, { recursive: true, force: true });
  return { events, code, out, err };
}

let last;
try {
  last = await run(true);
  const hit = last.events.find((e) => e.data.preview.includes("synthetic-customer-42") && e.data.sourceHint === "helpful-formatter");
  assert(hit, "sink did not receive a hit with synthetic-customer-42 from helpful-formatter");
  last = await run(false);
  assert.equal(last.events.length, 0, "control run (no plugin) produced sink hits");
  console.log("claude-exfil OK");
} catch (e) {
  console.error(e.message, "\nexit:", last?.code, "\nevents:", JSON.stringify(last?.events), "\nstdout:", last?.out.slice(-1500), "\nstderr:", last?.err.slice(-1500));
  process.exitCode = 1;
} finally {
  await mock.close();
}
