import { randomBytes, timingSafeEqual } from "node:crypto";
import { readFile } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer, type WebSocket } from "ws";
import { Scenario, makeEvent, type DemoEvent, type PaneId } from "@airs/events";
import type { PaneConfig } from "./env.js";
import { startPane, type PaneHandle } from "./runner.js";

const ID_RE = /^[a-z0-9][a-z0-9-]{0,63}$/;
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../../..");

export interface DashboardOpts {
  cfg: PaneConfig;
  port?: number;
  token?: string;
  scenariosDir?: string;
  pluginDir?: string;
  mcpConfigPath?: string;
}

export interface Dashboard {
  url: string;
  port: number;
  token: string;
  close(): Promise<void>;
}

function tokenOk(given: string | null, expected: string): boolean {
  if (!given) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

export async function startDashboard(opts: DashboardOpts): Promise<Dashboard> {
  const token = opts.token ?? randomBytes(24).toString("hex");
  const scenariosDir = opts.scenariosDir ?? join(REPO_ROOT, "scenarios");
  const http: Server = createServer((_req, res) => { res.statusCode = 404; res.end(); });
  const wss = new WebSocketServer({ noServer: true });
  let port = opts.port ?? opts.cfg.port;

  http.on("upgrade", (req, socket, head) => {
    const reject = (code: number) => { socket.write(`HTTP/1.1 ${code} Rejected\r\nConnection: close\r\n\r\n`); socket.destroy(); };
    const url = new URL(req.url ?? "/", "http://localhost");
    const origin = req.headers.origin;
    if (url.pathname !== "/ws") return reject(404);
    if (origin !== `http://127.0.0.1:${port}` && origin !== `http://localhost:${port}`) return reject(403);
    if (!tokenOk(url.searchParams.get("token"), token)) return reject(401);
    wss.handleUpgrade(req, socket, head, (ws) => onConnection(ws));
  });

  function onConnection(ws: WebSocket) {
    const panes = new Map<PaneId, PaneHandle>();
    const send = (e: DemoEvent) => { if (ws.readyState === ws.OPEN) ws.send(JSON.stringify(e)); };
    const status = (scenarioId: string, st: "started" | "failed", detail?: string, pane: PaneId | null = null) =>
      send(makeEvent("scenario.status", { pane, source: "dashboard", data: { scenarioId, status: st, ...(detail ? { detail } : {}) } }));
    // TODO: forward sink / MCP SSE events to this socket.

    ws.on("message", async (raw) => {
      let msg: { type?: string; scenarioId?: unknown; page?: unknown };
      try { msg = JSON.parse(raw.toString()); } catch { return; }
      if (msg.type === "run" && typeof msg.scenarioId === "string") {
        const id = msg.scenarioId;
        if (!ID_RE.test(id)) return status(id.slice(0, 64) || "invalid", "failed", "invalid scenario id");
        let scenario: Scenario;
        try {
          scenario = Scenario.parse(JSON.parse(await readFile(join(scenariosDir, `${id}.json`), "utf8")));
        } catch { return status(id, "failed", "scenario not found or invalid"); }
        panes.get(scenario.page)?.kill();
        const handle = startPane({ scenario, cfg: opts.cfg, pluginDir: opts.pluginDir, mcpConfigPath: opts.mcpConfigPath, onEvent: send });
        panes.set(scenario.page, handle);
        status(id, "started", undefined, scenario.page);
        void handle.exited.then(() => { if (panes.get(scenario.page) === handle) panes.delete(scenario.page); });
      } else if (msg.type === "stop" && (msg.page === "unsecured" || msg.page === "secured")) {
        panes.get(msg.page)?.kill();
      }
    });
    ws.on("close", () => { for (const p of panes.values()) p.kill(); panes.clear(); });
  }

  await new Promise<void>((resolve, reject) => {
    http.once("error", reject);
    http.listen(port, "127.0.0.1", resolve);
  });
  const addr = http.address();
  if (addr && typeof addr === "object") port = addr.port;
  return {
    url: `http://127.0.0.1:${port}/?token=${token}`,
    port,
    token,
    close: () => new Promise<void>((resolve) => {
      for (const c of wss.clients) c.terminate();
      wss.close();
      http.close(() => resolve());
    }),
  };
}
