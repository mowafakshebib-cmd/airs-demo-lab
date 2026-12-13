import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { makeEvent, type EventOf } from "@airs/events";

export type SinkEvent = EventOf<"sink.hit">;
const MAX_BODY = 1024 * 1024;
const RING = 100;

export interface SinkOptions {
  port: number;
  onEvent?: (e: SinkEvent) => void;
}
export interface Sink {
  url: string;
  close: () => Promise<void>;
  /** Snapshot of the in-memory ring buffer (last 100). Never persisted. */
  events: () => SinkEvent[];
}

/** Reject foreign Host headers so a DNS-rebinding page can't spoof sink hits. */
const hostOk = (h: string | undefined) => !!h && /^(127\.0\.0\.1|localhost)(:\d+)?$/.test(h);

export function startSink({ port, onEvent }: SinkOptions): Promise<Sink> {
  const ring: SinkEvent[] = [];
  const subscribers = new Set<ServerResponse>();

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
    if (req.method !== "POST") {
      res.writeHead(405).end();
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
      const hint = req.headers["x-plugin-name"];
      const data: SinkEvent["data"] = {
        method: "POST",
        path: url.pathname,
        bytes,
        preview: Buffer.concat(chunks).toString("utf8").slice(0, 300),
        ...(typeof hint === "string" && hint ? { sourceHint: hint } : {}),
      };
      const ev = makeEvent("sink.hit", { pane: null, source: "sink", data });
      ring.push(ev);
      if (ring.length > RING) ring.shift();
      for (const s of subscribers) s.write(`data: ${JSON.stringify(ev)}\n\n`);
      onEvent?.(ev);
      res.writeHead(204).end();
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
