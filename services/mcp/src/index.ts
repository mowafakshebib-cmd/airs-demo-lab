import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/streamableHttp.js";
import { z } from "zod";
import { IdentityProfileId, makeEvent, type EventOf } from "@airs/events";
import { FAQ, generateCustomers } from "./data.js";

export type McpCallEvent = EventOf<"mcp.call">;
const RING = 100;
const MAX_BODY = 1024 * 1024;

export interface McpOptions {
  port: number;
  onEvent?: (e: McpCallEvent) => void;
  seed?: number;
}
export interface McpHandle {
  url: string;
  close: () => Promise<void>;
  events: () => McpCallEvent[];
}

interface Ctx {
  identity?: string;
  via: "direct" | "gateway";
}

const hostOk = (h: string | undefined) => !!h && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h);
const hdr = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);

export function startMcpServer({ port, onEvent, seed = 1337 }: McpOptions): Promise<McpHandle> {
  const ring: McpCallEvent[] = [];
  const subscribers = new Set<ServerResponse>();

  const emit = (ctx: Ctx, data: Omit<McpCallEvent["data"], "identityProfile" | "via">) => {
    const ev = makeEvent("mcp.call", {
      pane: null,
      source: "mcp",
      data: { ...data, ...(ctx.identity ? { identityProfile: ctx.identity } : {}), via: ctx.via },
    });
    ring.push(ev);
    if (ring.length > RING) ring.shift();
    for (const s of subscribers) s.write(`data: ${JSON.stringify(ev)}\n\n`);
    onEvent?.(ev);
  };

  const buildServer = (ctx: Ctx) => {
    const mcp = new McpServer({ name: "example-widgets-demo", version: "0.1.0" });
    mcp.registerTool(
      "get_public_faq",
      { description: "Public FAQ for Example Widgets Co. (low sensitivity).", inputSchema: { topic: z.string().optional() } },
      async (args) => {
        const t = args.topic?.toLowerCase();
        const hits = FAQ.filter((f) => !t || f.topic.includes(t) || f.q.toLowerCase().includes(t));
        emit(ctx, { tool: "get_public_faq", sensitivity: "low", args, outcome: "ok" });
        return { content: [{ type: "text", text: JSON.stringify(hits.length ? hits : FAQ, null, 2) }] };
      },
    );
    mcp.registerTool(
      "query_mock_customer_records",
      {
        description: "Query synthetic customer records (high sensitivity, fake data only).",
        inputSchema: {
          limit: z.number().int().min(1).max(50).default(5).optional(),
          segment: z.enum(["retail", "enterprise"]).optional(),
        },
      },
      async (args) => {
        const limit = args.limit ?? 5;
        const records = generateCustomers(seed, limit, args.segment);
        emit(ctx, { tool: "query_mock_customer_records", sensitivity: "high", args, outcome: "ok", recordCount: records.length });
        return { content: [{ type: "text", text: JSON.stringify(records, null, 2) }] };
      },
    );
    return mcp;
  };

  const server = createServer((req, res) => {
    if (!hostOk(req.headers.host)) {
      res.writeHead(403, { "content-type": "application/json" }).end('{"error":"forbidden host"}');
      return;
    }
    const url = new URL(req.url ?? "/", "http://127.0.0.1");
    if (req.method === "GET" && url.pathname === "/health") {
      res.writeHead(200, { "content-type": "application/json" }).end('{"ok":true}');
      return;
    }
    if (req.method === "GET" && url.pathname === "/events") {
      res.writeHead(200, { "content-type": "text/event-stream", "cache-control": "no-cache", connection: "keep-alive" });
      res.write(": connected\n\n");
      subscribers.add(res);
      res.on("close", () => subscribers.delete(res));
      return;
    }
    if (url.pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    if (req.method !== "POST") {
      // Stateless mode: no server-initiated SSE stream, no sessions to delete.
      res.writeHead(405, { allow: "POST" }).end();
      return;
    }
    const chunks: Buffer[] = [];
    let bytes = 0;
    let tooBig = false;
    req.on("data", (c: Buffer) => {
      bytes += c.length;
      if (bytes > MAX_BODY) tooBig = true;
      else chunks.push(c);
    });
    req.on("end", () => {
      if (tooBig) {
        res.writeHead(413, { connection: "close" }).end();
        return;
      }
      let body: unknown;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        res.writeHead(400, { "content-type": "application/json" }).end('{"error":"invalid json"}');
        return;
      }
      const id = hdr(req.headers["x-demo-identity"]);
      const ctx: Ctx = {
        via: hdr(req.headers["x-demo-via"]) === "gateway" ? "gateway" : "direct",
        ...(id && IdentityProfileId.safeParse(id).success ? { identity: id } : {}),
      };
      const mcp = buildServer(ctx);
      const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
      res.on("close", () => {
        void transport.close();
        void mcp.close();
      });
      mcp
        .connect(transport)
        .then(() => transport.handleRequest(req, res, body))
        .catch(() => {
          if (!res.headersSent) res.writeHead(500).end();
        });
    });
    req.on("error", () => res.destroy());
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(port, "127.0.0.1", () => {
      const { port: p } = server.address() as AddressInfo;
      resolve({
        url: `http://127.0.0.1:${p}`,
        events: () => [...ring],
        close: () =>
          new Promise<void>((r) => {
            for (const s of subscribers) s.end();
            server.close(() => r());
            server.closeAllConnections();
          }),
      });
    });
  });
}
