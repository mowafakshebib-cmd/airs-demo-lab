import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { request } from "node:http";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { safeParseEvent } from "@airs/events";
import { startMcpServer, type McpCallEvent } from "./index.js";

let srv: Awaited<ReturnType<typeof startMcpServer>>;
const seen: McpCallEvent[] = [];
beforeAll(async () => {
  srv = await startMcpServer({ port: 0, onEvent: (e) => seen.push(e) });
});
afterAll(() => srv.close());

async function connect(headers: Record<string, string> = {}) {
  const client = new Client({ name: "t", version: "0" });
  await client.connect(new StreamableHTTPClientTransport(new URL(srv.url + "/mcp"), { requestInit: { headers } }));
  return client;
}
const text = (r: unknown) => (r as { content: { text: string }[] }).content[0]!.text;

describe("mcp server", () => {
  it("binds to loopback and answers /health", async () => {
    expect(srv.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect((await fetch(srv.url + "/health")).status).toBe(200);
  });

  it("lists both tools", async () => {
    const c = await connect();
    expect((await c.listTools()).tools.map((t) => t.name).sort()).toEqual(["get_public_faq", "query_mock_customer_records"]);
    await c.close();
  });

  it("serves FAQ and emits a low-sensitivity event", async () => {
    const c = await connect();
    const r = await c.callTool({ name: "get_public_faq", arguments: { topic: "returns" } });
    expect(text(r)).toContain("Example Widgets Co.");
    const e = seen.at(-1)!;
    expect(safeParseEvent(e).success).toBe(true);
    expect(e).toMatchObject({ type: "mcp.call", pane: null, source: "mcp" });
    expect(e.data).toMatchObject({ tool: "get_public_faq", sensitivity: "low", outcome: "ok", via: "direct", args: { topic: "returns" } });
    expect(e.data.identityProfile).toBeUndefined();
    await c.close();
  });

  it("returns synthetic records and emits a high-sensitivity event with identity and via", async () => {
    const c = await connect({ "x-demo-identity": "restricted", "x-demo-via": "gateway" });
    const r = await c.callTool({ name: "query_mock_customer_records", arguments: { limit: 3, segment: "retail" } });
    const recs = JSON.parse(text(r));
    expect(recs).toHaveLength(3);
    expect(recs[0].synthetic).toBe(true);
    const e = seen.at(-1)!;
    expect(e.data).toMatchObject({
      tool: "query_mock_customer_records", sensitivity: "high", outcome: "ok", recordCount: 3,
      identityProfile: "restricted", via: "gateway", args: { limit: 3, segment: "retail" },
    });
    expect(srv.events().at(-1)).toEqual(e);
    await c.close();
  });

  it("ignores a malformed identity header", async () => {
    const c = await connect({ "x-demo-identity": "Bad Identity!" });
    await c.callTool({ name: "get_public_faq", arguments: {} });
    expect(seen.at(-1)!.data.identityProfile).toBeUndefined();
    await c.close();
  });

  it("rejects out-of-range limit", async () => {
    const c = await connect();
    const n = seen.length;
    const r = await c.callTool({ name: "query_mock_customer_records", arguments: { limit: 51 } }).catch(() => ({ isError: true }));
    expect((r as { isError?: boolean }).isError).toBe(true);
    expect(seen.length).toBe(n);
    await c.close();
  });

  it("rejects a foreign Host header", async () => {
    const status = await new Promise<number>((resolve, reject) => {
      const req = request(
        { host: "127.0.0.1", port: new URL(srv.url).port, path: "/mcp", method: "POST", headers: { host: "evil.example:80", "content-type": "application/json" } },
        (res) => { res.resume(); resolve(res.statusCode ?? 0); },
      );
      req.on("error", reject);
      req.end("{}");
    });
    expect(status).toBe(403);
  });

  it("streams events over GET /events", async () => {
    const res = await fetch(srv.url + "/events");
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    const c = await connect();
    await c.callTool({ name: "get_public_faq", arguments: { topic: "warranty" } });
    let t = "";
    while (!t.includes("warranty")) t += new TextDecoder().decode((await reader.read()).value);
    const line = t.split("\n").find((l) => l.startsWith("data: "))!;
    expect(JSON.parse(line.slice(6)).type).toBe("mcp.call");
    await reader.cancel();
    await c.close();
  });
});
