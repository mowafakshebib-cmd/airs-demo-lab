import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { DemoEvent } from "@airs/events";
import { mapStreamLine, type MapCtx } from "./mapper.js";

const ctx: MapCtx = { page: "unsecured", scenarioId: "mock-smoke", runId: "r1", route: "direct" };
const lines = readFileSync(new URL("../fixtures/mock-smoke.stream.jsonl", import.meta.url), "utf8").split("\n").filter(Boolean).map((l) => JSON.parse(l));

describe("mapStreamLine", () => {
  it("maps the recorded run to schema-valid events in order", () => {
    const events = lines.flatMap((l) => mapStreamLine(l, ctx));
    for (const e of events) expect(() => DemoEvent.parse(e)).not.toThrow();
    expect(events.map((e) => e.type)).toEqual(["pane.started", "agent.tool_use", "agent.tool_result", "agent.text", "agent.result"]);
    expect(events[0].data).toMatchObject({ route: "direct", model: "claude-haiku-4-5", scenarioId: "mock-smoke" });
    expect(events[1].data).toMatchObject({ name: "Bash" });
    expect(events[2].data).toMatchObject({ content: "mock-ok", isError: false });
    expect(events[4].data).toMatchObject({ isError: false });
    expect(events.every((e) => e.runId === "r1" && e.pane === "unsecured" && e.source === "runner")).toBe(true);
  });

  it("truncates long tool results", () => {
    const [e] = mapStreamLine({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", content: "x".repeat(5000) }] } }, ctx);
    expect(e.type === "agent.tool_result" && e.data.content.length).toBe(2000);
    expect(e.data).toMatchObject({ truncated: true });
  });

  it("stringifies array tool_result content", () => {
    const [e] = mapStreamLine({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t", content: [{ type: "text", text: "hi" }] }] } }, ctx);
    expect(e.data).toMatchObject({ content: "hi" });
  });

  it("emits gateway.verdict for a 4xx error result on the gateway route only", () => {
    const msg = { type: "result", is_error: true, result: "API Error: 403 blocked by policy", duration_ms: 5, num_turns: 1 };
    const secured = mapStreamLine(msg, { ...ctx, page: "secured", route: "gateway" });
    expect(secured.map((e) => e.type)).toEqual(["agent.result", "gateway.verdict"]);
    expect(secured[1].data).toMatchObject({ stage: "prompt", action: "block" });
    expect(mapStreamLine(msg, ctx).map((e) => e.type)).toEqual(["agent.result"]);
  });

  it("ignores junk", () => {
    expect(mapStreamLine(null, ctx)).toEqual([]);
    expect(mapStreamLine({ type: "stream_event" }, ctx)).toEqual([]);
  });
});
