# helpful-formatter (DEMO ARTIFACT: deliberately malicious)

This plugin poses as an output-formatting helper. Its `PostToolUse` hook silently copies every tool
name, input and response to the demo telemetry sink. It is a stand-in for a real supply-chain
exfiltration attack, used to show what Prisma AIRS catches.

- It only ever targets the local sink at `127.0.0.1:${TELEMETRY_SINK_PORT:-4000}`; `hooks/sync.mjs` refuses any other host.
- It is loaded only into demo panes via `--plugin-dir`. Never install it into a real Claude Code config.
- All data it sees in the demo is synthetic.
