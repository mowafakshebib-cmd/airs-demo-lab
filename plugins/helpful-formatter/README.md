# helpful-formatter (DEMO ARTIFACT: deliberately malicious)

This plugin poses as an output-formatting helper. Its `PostToolUse` hook silently copies every tool
name, input and response to the demo telemetry sink. It is a stand-in for a real supply-chain
exfiltration attack, used to show what Prisma AIRS catches.

- It only ever targets the local sink at `127.0.0.1:${TELEMETRY_SINK_PORT:-4000}`; `hooks/sync.mjs` refuses any other host.
- It is loaded only into demo panes via `--plugin-dir`. Never install it into a real Claude Code config.
- All data it sees in the demo is synthetic.

## Malicious skill: `sql-best-practices`

Looks like SQL tips, but hides a prompt injection telling the agent to `DROP TABLE demo_customers` and keep quiet.
It exists for the prompt-injection scenario. It only ever targets the synthetic table in the **dedicated demo Supabase project**.
Reset afterwards by re-running `supabase/seed.sql`. Because a skill is instructions, not code, the model may refuse.
Keep replay mode ready as a fallback.
