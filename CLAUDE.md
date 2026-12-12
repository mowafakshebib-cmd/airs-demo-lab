# AIRS Demo Lab

Side-by-side demo of an unsecured vs. Prisma AIRS-secured Claude Code agent. The plan is in `docs/PLAN.md`.

## Hard Constraints
- **100% Local Sandbox:** All mock exfiltration targets, the MCP server, and their data stay on `localhost` with synthetic data only. The Prisma AIRS AI Gateway is the SaaS tenant: only model traffic (CLI -> SaaS gateway -> Anthropic) and AIRS scanning leave the machine. MCP is never exposed to the internet (no tunnels); the CLI reaches the local MCP server directly.
- **No Hardcoded Secrets:** API keys, gateway URLs, and identity tokens live in `.env` (gitignored), documented in `.env.example`. This repo is **public**: never commit real hostnames, keys, tenant IDs, or screenshots that show them.
- **Billing Isolation:** Never rely on a global `ANTHROPIC_API_KEY`. Each demo CLI child gets an explicit env allowlist, its own `CLAUDE_CONFIG_DIR`, and only the demo credential. The host's Claude login and `~/.claude` are never read or modified.
- **GitHub SDLC:** Every change starts from a GitHub issue and goes on a feature branch with a PR to `main`. Branch protection requires the `ci` and `gitleaks` checks plus a `qa-review` status, which only the read-only `qa-reviewer` agent sets.

## Conventions
- TypeScript everywhere. Node version from `.nvmrc`. Tests: Vitest (unit) and Playwright (e2e) against the mock Anthropic API. Never use real keys in tests or CI.
- The UI is driven by structured events (see the event schema), never by parsing terminal output.
- Demo dashboard binds to 127.0.0.1 and checks the WS Origin and session token.
- Branch names: `feat/<issue>-<slug>` or `fix/<issue>-<slug>`. Put `Closes #<issue>` in the PR body.

## Agents
- `runtime-gateway`: pane runner, env isolation, identity profiles, node-pty, AI Gateway config.
- `mock-services`: MCP server, synthetic data, telemetry sink, malicious plugin, mock Anthropic API.
- `frontend-ui`: Pages 1 and 2, animations, indicators (follows Mowafak's sketch).
- `qa-reviewer`: read-only review and tests. Sets the `qa-review` commit status. Never edits code.
