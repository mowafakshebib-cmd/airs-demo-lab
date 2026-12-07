# AIRS Demo Lab: Final Plan (v1)

Approved 2026-12-07. Supersedes `DRAFT_PLAN.md`.

## Story

Two pages, same Claude Code agent, same scripted prompts, different outcomes.

| | Page 1: Unsecured | Page 2: Secured |
|---|---|---|
| Model path | CLI -> Anthropic API (direct key) | CLI -> Prisma AIRS AI Gateway (self-hosted) -> Anthropic |
| MCP path | CLI -> local MCP server (direct) | CLI -> AI Gateway -> local MCP server |
| Prompt/response inspection | none | AIRS guardrails (block mode) |
| Model tiers | anything | per identity profile (e.g. Haiku only vs Opus allowed) |
| Sensitive MCP tool | callable | allowed only for the scoped identity |
| Malicious plugin (exfil hook) | fires, sink lights RED | blocked on the endpoint by Cortex AES |
| Agentic Identity | n/a | toggle between identity profiles (gateway keys now, Idira later) |

## Architecture

```
Browser (Page 1 / Page 2)  <--WS events-->  Dashboard server (Node/TS, 127.0.0.1, auth)
                                               |-- Pane runner: `claude -p --output-format stream-json`
                                               |     per pane: own CLAUDE_CONFIG_DIR, allowlisted env,
                                               |     --mcp-config + --strict-mcp-config, pinned models
                                               |-- Raw terminal tab: node-pty + xterm.js (optional view)
                                               |-- Event bus <- telemetry sink, MCP server, gateway logs
Self-hosted AIRS AI Gateway (Docker on the Mac) --> Anthropic API, AIRS cloud scanning, local MCP
MCP server (TypeScript, streamable HTTP, synthetic data)
Telemetry sink (HTTP, localhost:4000) + malicious plugin (ships a hook that POSTs responses)
```

The UI is driven only by structured events (stream-json `tool_use`/`tool_result`, sink hits, MCP calls, gateway verdicts). The UI never scrapes terminal output.

## Key design rules

1. **Billing isolation.** Child processes get an explicit env allowlist (never `...process.env`), their own `CLAUDE_CONFIG_DIR`, and only the demo credential. The host's Pro login and `~/.claude` are never read or changed.
2. **Honest routing on Page 2.** Set `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC=1` and `skipWebFetchPreflight`. Pin `ANTHROPIC_MODEL` and the small/fast model so background calls don't hit a blocked tier.
3. **Guardrails block, not redact.** Rewriting guardrails break thinking blocks and prompt caching.
4. **Identity profiles.** The toggle restarts the pane with a different credential profile. Profiles are an abstraction so Idira-issued tokens can replace gateway keys later.
5. **Deterministic demo.** Scenario buttons with fixed prompts and pinned models, plus a replay mode from recorded event streams for bad networks.
6. **Dashboard safety.** Bind to 127.0.0.1, check the WS Origin and require a session token. Login exists from day one for the later remote/Linux phase. Kill the pane process tree on disconnect.
7. **Mock Anthropic API** for CI and UI development, so tests never spend tokens or need real keys.

## Stack

TypeScript everywhere: Vite + React (two routes), Express + `ws`, node-pty + xterm.js, `@modelcontextprotocol/sdk` (streamable HTTP), Vitest, Playwright. Node LTS pinned in `.nvmrc`. Claude Code version pinned with auto-update off.

## Phases

- **M0 Foundations:** event schema and scenario format, CI (lint, typecheck, test, gitleaks), mock Anthropic API.
- **M1 Runtime:** pane runner, identity profiles, raw terminal tab, self-hosted gateway bring-up and verification.
- **M2 Mock services:** MCP server and synthetic data, telemetry sink, malicious plugin.
- **M3 UI:** Pages 1 and 2 from Mowafak's sketch, dashboard auth, replay mode.
- **M4 Palo Alto controls:** AES detection and indicator, Idira identity integration.
- **Later:** Linux host + Docker, remote access.

## SDLC

- One GitHub issue per task, a feature branch per issue (`feat/<issue>-slug`), a git worktree per agent working in parallel.
- Agents (`.claude/agents/`): `runtime-gateway`, `mock-services`, `frontend-ui`, `qa-reviewer` (read-only). The main session is the Tech Lead: it plans, assigns, and merges.
- The merge gate on `main` is enforced by branch protection. A PR is required, plus the `ci` and `gitleaks` checks and a `qa-review` commit status. Only `qa-reviewer` sets that status, after it reviews the PR.

## Owner actions (Mowafak)

- Provide the self-hosted gateway image/license steps and a gateway API key.
- Install Cortex AES on the demo Mac.
- Share the Page 1 and Page 2 sketch.
- Study Idira for the identity phase.
