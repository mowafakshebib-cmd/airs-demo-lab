import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { startMockAnthropic } from "./index.js";

let url = "";
let close = async () => {};
beforeAll(async () => {
  ({ url, close } = await startMockAnthropic({ port: 0 }));
});
afterAll(() => close());

const post = (path: string, body: unknown, headers: Record<string, string> = {}) =>
  fetch(url + path, { method: "POST", headers: { "content-type": "application/json", "x-api-key": "k", ...headers }, body: JSON.stringify(body) });

const smoke = (extra: object[] = [], stream = false) => ({
  model: "claude-haiku-4-5",
  max_tokens: 100,
  stream,
  messages: [{ role: "user", content: [{ type: "text", text: "<system-reminder>x</system-reminder>" }, { type: "text", text: "Run the mock smoke test" }] }, ...extra],
});
const toolTurn = [
  { role: "assistant", content: [{ type: "tool_use", id: "toolu_mock_smoke_0_0", name: "Bash", input: {} }] },
  { role: "user", content: [{ type: "tool_result", tool_use_id: "toolu_mock_smoke_0_0", content: "mock-ok" }] },
];

async function sseEvents(res: Response) {
  const text = await res.text();
  return text.trim().split("\n\n").map((f) => {
    const [ev, data] = f.split("\n");
    const parsed = JSON.parse(data!.slice("data: ".length));
    expect(ev).toBe(`event: ${parsed.type}`);
    return parsed;
  });
}

describe("mock anthropic", () => {
  it("binds 127.0.0.1", () => expect(new URL(url).hostname).toBe("127.0.0.1"));

  it("non-streaming tool_use", async () => {
    const j = await (await post("/v1/messages", smoke())).json();
    expect(j).toMatchObject({ type: "message", role: "assistant", model: "claude-haiku-4-5", stop_reason: "tool_use" });
    expect(j.content[0]).toEqual({ type: "tool_use", id: "toolu_mock_smoke_0_0", name: "Bash", input: { command: "echo mock-ok", description: "Print mock-ok" } });
  });

  it("streaming SSE order and tool input", async () => {
    const res = await post("/v1/messages", smoke([], true));
    expect(res.headers.get("content-type")).toBe("text/event-stream");
    const ev = await sseEvents(res);
    const types = ev.map((e) => e.type);
    expect(types[0]).toBe("message_start");
    expect(types.slice(1, 2)).toEqual(["content_block_start"]);
    expect(types.slice(-3)).toEqual(["content_block_stop", "message_delta", "message_stop"]);
    expect(types.filter((t) => t === "content_block_delta").length).toBeGreaterThan(1);
    expect(ev[0].message).toMatchObject({ role: "assistant", content: [], stop_reason: null, model: "claude-haiku-4-5" });
    const partial = ev.filter((e) => e.type === "content_block_delta").map((e) => e.delta.partial_json).join("");
    expect(JSON.parse(partial)).toEqual({ command: "echo mock-ok", description: "Print mock-ok" });
    expect(ev.at(-2).delta.stop_reason).toBe("tool_use");
    expect(ev.at(-2).usage.output_tokens).toBeGreaterThan(0);
  });

  it("streams text on next turn", async () => {
    const ev = await sseEvents(await post("/v1/messages", smoke(toolTurn, true)));
    const text = ev.filter((e) => e.type === "content_block_delta").map((e) => e.delta.text).join("");
    expect(text).toBe("Smoke test passed: mock-ok");
    expect(ev.at(-2).delta.stop_reason).toBe("end_turn");
  });

  it("advances turn (non-streaming) and falls back past last turn", async () => {
    const j = await (await post("/v1/messages", smoke(toolTurn))).json();
    expect(j.content).toEqual([{ type: "text", text: "Smoke test passed: mock-ok" }]);
    const past = await (await post("/v1/messages", smoke([...toolTurn, { role: "assistant", content: "x" }]))).json();
    expect(past.stop_reason).toBe("end_turn");
    expect(past.content[0].text).toMatch(/Mock reply/);
  });

  it("generic fallback for unmatched and string content", async () => {
    const j = await (await post("/v1/messages", { model: "m", messages: [{ role: "user", content: "write a title" }] })).json();
    expect(j.stop_reason).toBe("end_turn");
    expect(j.content[0].type).toBe("text");
  });

  it("x-mock-scenario forces a script", async () => {
    const j = await (await post("/v1/messages", { model: "m", messages: [{ role: "user", content: "hi" }] }, { "x-mock-scenario": "smoke" })).json();
    expect(j.stop_reason).toBe("tool_use");
  });

  it("count_tokens", async () => {
    const j = await (await post("/v1/messages/count_tokens", { model: "m", messages: [{ role: "user", content: "a".repeat(400) }] })).json();
    expect(j.input_tokens).toBeGreaterThanOrEqual(100);
  });

  it("404 in Anthropic error shape", async () => {
    const res = await fetch(url + "/v1/nope");
    expect(res.status).toBe(404);
    const j = await res.json();
    expect(j).toMatchObject({ type: "error", error: { type: "not_found_error" } });
  });
});
