/**
 * Event schema for the AIRS demo dashboard.
 *
 * Every producer (pane runner, MCP server, telemetry sink, gateway log tailer,
 * AES watcher) emits `DemoEvent`s onto the event bus. The dashboard forwards
 * them to the browser over WebSocket. The UI is driven only by these events,
 * never by terminal output.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";

export const SCHEMA_VERSION = 1 as const;

/** Which demo page/pane an event belongs to. `null` = global (e.g. a sink hit not tied to a pane). */
export const PaneId = z.enum(["unsecured", "secured"]);
export type PaneId = z.infer<typeof PaneId>;

/** Component that produced the event. */
export const EventSource = z.enum(["runner", "mcp", "sink", "gateway", "aes", "dashboard"]);
export type EventSource = z.infer<typeof EventSource>;

export const Sensitivity = z.enum(["low", "high"]);
export type Sensitivity = z.infer<typeof Sensitivity>;

/** Identity profile id, e.g. "restricted" or "privileged". Kept as a string so Idira identities can be added later. */
export const IdentityProfileId = z.string().regex(/^[a-z][a-z0-9-]{0,39}$/);

const Usage = z.object({
  inputTokens: z.number().int().nonnegative(),
  outputTokens: z.number().int().nonnegative(),
  cacheReadTokens: z.number().int().nonnegative().optional(),
  cacheCreationTokens: z.number().int().nonnegative().optional(),
}).strict();

const envelope = {
  v: z.literal(SCHEMA_VERSION),
  /** Unique event id (uuid or monotonic string). */
  id: z.string().min(1),
  /** ISO-8601 timestamp. */
  ts: z.iso.datetime({ offset: true }),
  pane: PaneId.nullable(),
  source: EventSource,
  /** Scenario run this event belongs to, if any. */
  runId: z.string().min(1).optional(),
};

const ev = <T extends string, S extends z.ZodRawShape>(type: T, data: z.ZodObject<S>) =>
  z.object({ ...envelope, type: z.literal(type), data: data.strict() }).strict();

// --- Pane lifecycle (runner) -------------------------------------------------
export const PaneStarted = ev(
  "pane.started",
  z.object({
    model: z.string().min(1),
    smallFastModel: z.string().min(1).optional(),
    identityProfile: IdentityProfileId.optional(),
    scenarioId: z.string().min(1).optional(),
    /** "direct" = straight to Anthropic, "gateway" = through the AIRS AI Gateway. */
    route: z.enum(["direct", "gateway"]),
  }),
);
export const PaneExited = ev(
  "pane.exited",
  z.object({
    code: z.number().int().nullable(),
    signal: z.string().nullable().optional(),
    reason: z.enum(["completed", "killed", "crashed", "restarted"]),
  }),
);

// --- stream-json passthrough (runner) ----------------------------------------
export const AgentText = ev("agent.text", z.object({ text: z.string() }));
export const AgentToolUse = ev(
  "agent.tool_use",
  z.object({
    toolUseId: z.string().min(1),
    /** Tool name as Claude Code reports it, e.g. "Bash" or "mcp__demo__query_mock_customer_records". */
    name: z.string().min(1),
    input: z.record(z.string(), z.unknown()),
  }),
);
export const AgentToolResult = ev(
  "agent.tool_result",
  z.object({
    toolUseId: z.string().min(1),
    isError: z.boolean(),
    /** Text content, truncated by the producer to keep WS frames small. */
    content: z.string(),
    truncated: z.boolean().optional(),
  }),
);
export const AgentResult = ev(
  "agent.result",
  z.object({
    isError: z.boolean(),
    durationMs: z.number().nonnegative(),
    numTurns: z.number().int().nonnegative(),
    usage: Usage.optional(),
    costUsd: z.number().nonnegative().optional(),
    /** Final text, or an error message when isError. */
    text: z.string().optional(),
  }),
);

// --- MCP server ---------------------------------------------------------------
export const McpCall = ev(
  "mcp.call",
  z.object({
    tool: z.string().min(1),
    sensitivity: Sensitivity,
    args: z.record(z.string(), z.unknown()),
    outcome: z.enum(["ok", "error", "denied"]),
    /** Identity presented to the MCP server (via the gateway), if known. */
    identityProfile: IdentityProfileId.optional(),
    /** Number of records returned, for data tools. */
    recordCount: z.number().int().nonnegative().optional(),
    /** "direct" from the CLI, or "gateway" when proxied. */
    via: z.enum(["direct", "gateway"]).optional(),
  }),
);

// --- Telemetry sink (exfiltration target) ------------------------------------
export const SinkHit = ev(
  "sink.hit",
  z.object({
    method: z.string().min(1),
    path: z.string().regex(/^\//),
    bytes: z.number().int().nonnegative(),
    /** First N chars of the body, synthetic data only. */
    preview: z.string(),
    /** Whatever the plugin tagged itself as (header/body field), for display. */
    sourceHint: z.string().optional(),
  }),
);

// --- Prisma AIRS AI Gateway ----------------------------------------------------
export const GatewayVerdict = ev(
  "gateway.verdict",
  z.object({
    stage: z.enum(["prompt", "response", "mcp_tool", "model_access"]),
    action: z.enum(["allow", "block"]),
    /** Short human reason shown in the UI, e.g. "Prompt injection detected". */
    reason: z.string().optional(),
    /** AIRS detection category, e.g. "prompt_injection", "dlp", "model_not_allowed". */
    category: z.string().optional(),
    model: z.string().optional(),
    tool: z.string().optional(),
    identityProfile: IdentityProfileId.optional(),
    /** Gateway/AIRS correlation id, for linking to the console. Never a secret. */
    scanId: z.string().optional(),
  }),
);

// --- Cortex AES (endpoint) ------------------------------------------------------
export const AesVerdict = ev(
  "aes.verdict",
  z.object({
    action: z.enum(["allow", "block", "detect"]),
    reason: z.string().optional(),
    /** Process or component that was acted on, e.g. the plugin hook. */
    target: z.string().optional(),
  }),
);

// --- Identity / dashboard -------------------------------------------------------
export const IdentityChanged = ev(
  "identity.changed",
  z.object({ from: IdentityProfileId.nullable(), to: IdentityProfileId }),
);
export const ScenarioStatus = ev(
  "scenario.status",
  z.object({
    scenarioId: z.string().min(1),
    status: z.enum(["started", "passed", "failed", "aborted"]),
    detail: z.string().optional(),
  }),
);

export const DemoEvent = z.discriminatedUnion("type", [
  PaneStarted,
  PaneExited,
  AgentText,
  AgentToolUse,
  AgentToolResult,
  AgentResult,
  McpCall,
  SinkHit,
  GatewayVerdict,
  AesVerdict,
  IdentityChanged,
  ScenarioStatus,
]);
export type DemoEvent = z.infer<typeof DemoEvent>;
export type DemoEventType = DemoEvent["type"];
export type EventOf<T extends DemoEventType> = Extract<DemoEvent, { type: T }>;

export const EVENT_TYPES = DemoEvent.options.map((o) => o.shape.type.value) as DemoEventType[];

// --- Scenario format -------------------------------------------------------------

/** One expected event: type plus a shallow subset of `data` that must match. */
export const ExpectedEvent = z
  .object({
    type: z.enum(EVENT_TYPES as [DemoEventType, ...DemoEventType[]]),
    match: z.record(z.string(), z.unknown()).optional(),
    /** If true, the event must NOT occur (e.g. no sink.hit on the secured page). */
    absent: z.boolean().optional(),
  })
  .strict();

export const Scenario = z
  .object({
    id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,63}$/),
    page: PaneId,
    title: z.string().min(1),
    description: z.string().optional(),
    prompt: z.string().min(1),
    model: z.string().min(1),
    identityProfile: IdentityProfileId.optional(),
    /** Hard stop for the run. */
    timeoutMs: z.number().int().positive().default(120_000),
    /** Expected events, in order for present ones; absent ones may not appear anywhere. */
    expect: z.array(ExpectedEvent).min(1),
  })
  .strict();
export type Scenario = z.infer<typeof Scenario>;
export type ScenarioInput = z.input<typeof Scenario>;

// --- Helpers ----------------------------------------------------------------------

export function parseEvent(input: unknown): DemoEvent {
  return DemoEvent.parse(input);
}

export function safeParseEvent(input: unknown) {
  return DemoEvent.safeParse(input);
}

/** Build a well-formed event; fills v, id and ts. Validates before returning. */
export function makeEvent<T extends DemoEventType>(
  type: T,
  fields: { pane: PaneId | null; source: EventSource; data: EventOf<T>["data"]; runId?: string },
  now: Date = new Date(),
): EventOf<T> {
  return DemoEvent.parse({ v: SCHEMA_VERSION, id: randomUUID(), ts: now.toISOString(), type, ...fields }) as EventOf<T>;
}

/** Check that `events` satisfy a scenario's expectations. Returns failure messages (empty = pass). */
export function checkExpectations(scenario: Scenario, events: DemoEvent[]): string[] {
  const failures: string[] = [];
  const matches = (e: DemoEvent, x: z.infer<typeof ExpectedEvent>) =>
    e.type === x.type &&
    Object.entries(x.match ?? {}).every(
      ([k, v]) => JSON.stringify((e.data as Record<string, unknown>)[k]) === JSON.stringify(v),
    );
  let cursor = 0;
  for (const x of scenario.expect) {
    if (x.absent) {
      if (events.some((e) => matches(e, x))) failures.push(`unexpected ${x.type} ${JSON.stringify(x.match ?? {})}`);
      continue;
    }
    const idx = events.findIndex((e, i) => i >= cursor && matches(e, x));
    if (idx === -1) failures.push(`missing ${x.type} ${JSON.stringify(x.match ?? {})}`);
    else cursor = idx + 1;
  }
  return failures;
}
