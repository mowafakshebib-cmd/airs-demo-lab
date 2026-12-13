import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { loadConfig } from "./config.js";
import { startDashboard, type Dashboard } from "./server.js";

let d: Dashboard;
beforeAll(async () => { d = await startDashboard({ cfg: loadConfig({ PATH: "/usr/bin" }), port: 0 }); });
afterAll(async () => { await d.close(); });

const connect = (token: string, origin: string) =>
  new Promise<"open" | "rejected">((resolve) => {
    const ws = new WebSocket(`ws://127.0.0.1:${d.port}/ws?token=${token}`, { headers: { Origin: origin } });
    ws.on("open", () => { ws.close(); resolve("open"); });
    ws.on("error", () => resolve("rejected"));
  });

describe("ws auth", () => {
  it("accepts correct origin + token", async () => {
    expect(await connect(d.token, `http://127.0.0.1:${d.port}`)).toBe("open");
    expect(await connect(d.token, `http://localhost:${d.port}`)).toBe("open");
  });
  it("rejects bad origin", async () => {
    expect(await connect(d.token, "http://evil.example")).toBe("rejected");
    expect(await connect(d.token, `http://127.0.0.1:${d.port + 1}`)).toBe("rejected");
  });
  it("rejects bad or missing token", async () => {
    expect(await connect("wrong", `http://127.0.0.1:${d.port}`)).toBe("rejected");
    expect(await connect("", `http://127.0.0.1:${d.port}`)).toBe("rejected");
  });
  it("rejects a run with an invalid scenario id without touching the filesystem", async () => {
    const ws = new WebSocket(`ws://127.0.0.1:${d.port}/ws?token=${d.token}`, { headers: { Origin: `http://127.0.0.1:${d.port}` } });
    const msg = await new Promise<{ type: string; data: { status: string; detail: string } }>((resolve) => {
      ws.on("open", () => ws.send(JSON.stringify({ type: "run", scenarioId: "../../etc/passwd" })));
      ws.on("message", (m) => { resolve(JSON.parse(m.toString())); ws.close(); });
    });
    expect(msg.type).toBe("scenario.status");
    expect(msg.data).toMatchObject({ status: "failed", detail: "invalid scenario id" });
  });
});
