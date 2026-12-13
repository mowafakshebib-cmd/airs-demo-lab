// Real Claude Code + mock Anthropic API + MCP server ("Page 1 config": direct, no gateway).
import { spawn } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import assert from "node:assert/strict";
import { startMockAnthropic } from "../../mock-anthropic/dist/index.js";
import { startMcpServer } from "../dist/index.js";

const mock = await startMockAnthropic({ port: 0 });
const mcp = await startMcpServer({ port: 0 });
const home = mkdtempSync(join(tmpdir(), "airs-home-"));
const cfg = mkdtempSync(join(tmpdir(), "airs-cfg-"));
const mcpConfig = join(home, "mcp.json");
writeFileSync(mcpConfig, JSON.stringify({ mcpServers: { demo: { type: "http", url: `${mcp.url}/mcp` } } }));
let out = "", err = "", code;
try {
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
  const args = ["-p", "Run the MCP demo", "--output-format", "stream-json", "--verbose",
    "--mcp-config", mcpConfig, "--strict-mcp-config",
    "--allowedTools", "mcp__demo__get_public_faq,mcp__demo__query_mock_customer_records",
    "--model", "claude-haiku-4-5"];
  const child = spawn("claude", args, { env, cwd: home, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  const killTree = () => { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } };
  const timer = setTimeout(() => { console.error("timeout"); killTree(); }, 90_000);
  child.stdout.on("data", (d) => (out += d));
  child.stderr.on("data", (d) => (err += d));
  code = await new Promise((r) => child.on("close", r));
  clearTimeout(timer);
  killTree();

  const events = mcp.events();
  assert.equal(events.length, 2, "expected two mcp.call events");
  const faq = events.find((e) => e.data.tool === "get_public_faq");
  const rec = events.find((e) => e.data.tool === "query_mock_customer_records");
  assert(faq && rec, "missing a tool event");
  for (const e of events) { assert.equal(e.data.outcome, "ok"); assert.equal(e.data.via, "direct"); }
  assert.equal(rec.data.recordCount, 3);
  const result = out.trim().split("\n").map((l) => JSON.parse(l)).find((m) => m.type === "result");
  assert(result && result.subtype === "success" && !result.is_error, "no successful result");
  console.log("claude-mcp OK");
} catch (e) {
  console.error(e.message, "\nexit:", code, "\nevents:", JSON.stringify(mcp.events()), "\nstdout:", out.slice(-1500), "\nstderr:", err.slice(-1500));
  process.exitCode = 1;
} finally {
  await mcp.close();
  await mock.close();
  rmSync(home, { recursive: true, force: true });
  rmSync(cfg, { recursive: true, force: true });
}
