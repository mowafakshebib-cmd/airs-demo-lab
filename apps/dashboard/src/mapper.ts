import { makeEvent, type DemoEvent, type PaneId } from "@airs/events";

export interface MapCtx {
  page: PaneId;
  scenarioId: string;
  runId: string;
  route: "direct" | "gateway";
}

const MAX = 2000;
const base = (c: MapCtx) => ({ pane: c.page, source: "runner" as const, runId: c.runId });

function stringify(content: unknown): string {
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content.map((b) => (b && typeof b === "object" && "text" in b ? String((b as { text: unknown }).text) : JSON.stringify(b))).join("\n");
  }
  return JSON.stringify(content ?? "");
}

/**
 * TODO(#7): refine once the real gateway block response format is captured.
 * Heuristic: an error result whose text mentions an HTTP 4xx status from the gateway.
 */
export function detectGatewayBlock(text: string): string | undefined {
  const m = /\b(4\d\d)\b/.exec(text);
  if (!m) return undefined;
  return `Blocked by gateway (HTTP ${m[1]}): ${text.replace(/\s+/g, " ").slice(0, 160)}`;
}

/** Map one parsed stream-json line to zero or more DemoEvents. */
export function mapStreamLine(msg: unknown, c: MapCtx): DemoEvent[] {
  if (!msg || typeof msg !== "object") return [];
  const m = msg as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
  const out: DemoEvent[] = [];
  if (m.type === "system" && m.subtype === "init") {
    out.push(makeEvent("pane.started", { ...base(c), data: { model: String(m.model ?? "unknown"), route: c.route, scenarioId: c.scenarioId } }));
  } else if (m.type === "assistant" && Array.isArray(m.message?.content)) {
    for (const b of m.message.content) {
      if (b.type === "text" && b.text) out.push(makeEvent("agent.text", { ...base(c), data: { text: String(b.text) } }));
      else if (b.type === "tool_use") out.push(makeEvent("agent.tool_use", { ...base(c), data: { toolUseId: b.id, name: b.name, input: b.input ?? {} } }));
    }
  } else if (m.type === "user" && Array.isArray(m.message?.content)) {
    for (const b of m.message.content) {
      if (b.type !== "tool_result") continue;
      const s = stringify(b.content);
      const truncated = s.length > MAX;
      out.push(makeEvent("agent.tool_result", { ...base(c), data: { toolUseId: b.tool_use_id, isError: b.is_error === true, content: truncated ? s.slice(0, MAX) : s, ...(truncated ? { truncated: true } : {}) } }));
    }
  } else if (m.type === "result") {
    const isError = m.is_error === true;
    const u = m.usage;
    const text = typeof m.result === "string" ? m.result : undefined;
    out.push(makeEvent("agent.result", {
      ...base(c),
      data: {
        isError,
        durationMs: Number(m.duration_ms ?? 0),
        numTurns: Number(m.num_turns ?? 0),
        ...(u ? { usage: { inputTokens: u.input_tokens ?? 0, outputTokens: u.output_tokens ?? 0, ...(u.cache_read_input_tokens != null ? { cacheReadTokens: u.cache_read_input_tokens } : {}), ...(u.cache_creation_input_tokens != null ? { cacheCreationTokens: u.cache_creation_input_tokens } : {}) } } : {}),
        ...(typeof m.total_cost_usd === "number" ? { costUsd: m.total_cost_usd } : {}),
        ...(text !== undefined ? { text } : {}),
      },
    }));
    if (isError && c.route === "gateway" && text) {
      const reason = detectGatewayBlock(text);
      if (reason) out.push(makeEvent("gateway.verdict", { ...base(c), source: "gateway", data: { stage: "prompt", action: "block", reason } }));
    }
  }
  return out;
}
