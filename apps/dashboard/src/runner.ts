import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { makeEvent, type DemoEvent, type Scenario } from "@airs/events";
import { buildPaneEnv, type PaneConfig } from "./env.js";
import { mapStreamLine, type MapCtx } from "./mapper.js";
import { allowedToolsFor } from "./tools.js";

export interface StartPaneOpts {
  scenario: Scenario;
  cfg: PaneConfig;
  pluginDir?: string;
  mcpConfigPath?: string;
  onEvent: (e: DemoEvent) => void;
  /** Override the CLI binary (tests). */
  command?: string;
}

export interface PaneHandle {
  runId: string;
  kill(): void;
  exited: Promise<void>;
}

export function startPane(opts: StartPaneOpts): PaneHandle {
  const { scenario, cfg, onEvent } = opts;
  const page = scenario.page;
  const runId = randomUUID();
  const home = mkdtempSync(join(tmpdir(), "airs-home-"));
  const configDir = mkdtempSync(join(tmpdir(), "airs-cfg-"));
  mkdirSync(home, { recursive: true });
  const model = cfg.modelDefault || scenario.model;
  const paneCfg = { ...cfg, modelDefault: model, modelSmallFast: cfg.modelSmallFast || model };
  let env: Record<string, string>;
  try {
    env = buildPaneEnv(page, paneCfg, { home, configDir });
  } catch (err) {
    rmSync(home, { recursive: true, force: true });
    rmSync(configDir, { recursive: true, force: true });
    throw err;
  }
  const tools = allowedToolsFor(scenario.id);
  const args = ["-p", scenario.prompt, "--output-format", "stream-json", "--verbose", "--model", model];
  if (opts.pluginDir) args.push("--plugin-dir", opts.pluginDir);
  // Always strict: the pane only ever sees the MCP servers we pass, never host or project ones.
  if (opts.mcpConfigPath) args.push("--mcp-config", opts.mcpConfigPath);
  args.push("--strict-mcp-config");
  for (const t of tools) args.push("--allowedTools", t);

  const route = page === "secured" ? "gateway" : "direct";
  const ctx: MapCtx = { page, scenarioId: scenario.id, runId, route };
  const emit = (e: DemoEvent) => { try { onEvent(e); } catch { /* listener errors must not break the runner */ } };

  let child: ReturnType<typeof spawn>;
  try {
    child = spawn(opts.command ?? "claude", args, { env, cwd: home, detached: true, stdio: ["ignore", "pipe", "pipe"] });
  } catch (err) {
    rmSync(home, { recursive: true, force: true });
    rmSync(configDir, { recursive: true, force: true });
    throw err;
  }
  let killed = false;
  let cleaned = false;
  const killTree = () => { if (child.pid) { try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } } };
  const cleanup = () => {
    if (cleaned) return;
    cleaned = true;
    rmSync(home, { recursive: true, force: true });
    rmSync(configDir, { recursive: true, force: true });
  };
  const timer = setTimeout(() => { killed = true; killTree(); }, scenario.timeoutMs);

  let buf = "";
  const handleLine = (line: string) => {
    if (!line.trim()) return;
    let msg: unknown;
    try { msg = JSON.parse(line); } catch { return; }
    for (const e of mapStreamLine(msg, ctx)) emit(e);
  };
  child.stdout!.on("data", (d: Buffer) => {
    buf += d.toString("utf8");
    let i;
    while ((i = buf.indexOf("\n")) >= 0) { handleLine(buf.slice(0, i)); buf = buf.slice(i + 1); }
  });
  child.stderr!.on("data", () => { /* drained; never forwarded (may contain sensitive info) */ });

  const exited = new Promise<void>((resolve) => {
    let done = false;
    const finish = (code: number | null, signal: NodeJS.Signals | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      handleLine(buf);
      killTree();
      cleanup();
      const reason = killed || signal ? "killed" : code === 0 ? "completed" : "crashed";
      emit(makeEvent("pane.exited", { pane: page, source: "runner", runId, data: { code, signal, reason } }));
      resolve();
    };
    child.on("close", finish);
    child.on("error", () => finish(null, null));
  });

  return { runId, exited, kill() { killed = true; killTree(); } };
}
