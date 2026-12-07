# @airs/events

Single source of truth for every event the dashboard UI consumes, plus the scenario file format.

- `src/index.ts`: zod schemas, TS types, `makeEvent`, `parseEvent`, `checkExpectations`.
- `schema/*.schema.json`: generated JSON Schema (`npm run gen:schema -w @airs/events`). A test fails if it is stale.
- `fixtures/`: example event streams for the unsecured and secured pages (also used by UI dev and replay mode).
- Scenarios live in `/scenarios/*.json` and validate against `Scenario`.

| type | source | meaning |
|---|---|---|
| `pane.started` / `pane.exited` | runner | Claude Code pane lifecycle (model, route, identity) |
| `agent.text` / `agent.tool_use` / `agent.tool_result` / `agent.result` | runner | stream-json passthrough |
| `mcp.call` | mcp | every MCP tool call, with sensitivity and outcome |
| `sink.hit` | sink | payload received by the telemetry sink (RED light) |
| `gateway.verdict` | gateway | AIRS allow/block per stage (prompt, response, MCP tool, model access) |
| `aes.verdict` | aes | Cortex AES endpoint verdict |
| `identity.changed` | dashboard | identity profile toggle |
| `scenario.status` | dashboard | scenario run started/passed/failed |

All events share the envelope `{ v: 1, id, ts, pane, source, runId?, type, data }`. Objects are strict: unknown fields are rejected.
