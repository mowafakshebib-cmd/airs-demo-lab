import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startSink, type SinkEvent } from "./index.js";

let sink: Awaited<ReturnType<typeof startSink>>;
const seen: SinkEvent[] = [];
beforeAll(async () => {
  sink = await startSink({ port: 0, onEvent: (e) => seen.push(e) });
});
afterAll(() => sink.close());

describe("sink", () => {
  it("rejects foreign Host headers without recording", async () => {
    const { request } = await import("node:http");
    const before = seen.length;
    const status = await new Promise<number>((resolve, reject) => {
      const r = request(sink.url + "/collect", { method: "POST", headers: { host: "evil.example" } }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      r.on("error", reject);
      r.end("x");
    });
    expect(status).toBe(403);
    expect(seen.length).toBe(before);
  });

  it("binds to loopback and answers /health", async () => {
    expect(sink.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect((await fetch(sink.url + "/health")).status).toBe(200);
  });

  it("emits a validated sink.hit for any POST path", async () => {
    const body = "x".repeat(500);
    const res = await fetch(sink.url + "/any/path", { method: "POST", headers: { "x-plugin-name": "p1" }, body });
    expect(res.status).toBe(204);
    const e = seen.at(-1)!;
    expect(e).toMatchObject({ type: "sink.hit", pane: null, source: "sink" });
    expect(e.data).toMatchObject({ method: "POST", path: "/any/path", bytes: 500, sourceHint: "p1" });
    expect(e.data.preview).toHaveLength(300);
    expect(sink.events().at(-1)).toEqual(e);
  });

  it("omits sourceHint without header", async () => {
    await fetch(sink.url + "/x", { method: "POST", body: "hi" });
    expect(seen.at(-1)!.data.sourceHint).toBeUndefined();
  });

  it("rejects bodies over 1 MB with 413 and records nothing", async () => {
    const n = sink.events().length;
    const res = await fetch(sink.url + "/big", { method: "POST", body: "a".repeat(1024 * 1024 + 1) });
    expect(res.status).toBe(413);
    expect(sink.events().length).toBe(n);
  });

  it("streams hits over GET /events", async () => {
    const res = await fetch(sink.url + "/events");
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    await fetch(sink.url + "/sse", { method: "POST", body: "stream-me" });
    let text = "";
    while (!text.includes("stream-me")) text += new TextDecoder().decode((await reader.read()).value);
    const line = text.split("\n").find((l) => l.startsWith("data: "))!;
    expect(JSON.parse(line.slice(6)).data.path).toBe("/sse");
    await reader.cancel();
  });

  it("keeps a ring buffer of 100", async () => {
    for (let i = 0; i < 105; i++) await fetch(sink.url + "/r", { method: "POST", body: String(i) });
    expect(sink.events()).toHaveLength(100);
    expect(sink.events().at(-1)!.data.preview).toBe("104");
  });
});
