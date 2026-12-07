# @airs/mock-anthropic

Mock Anthropic Messages API on 127.0.0.1 (`MOCK_ANTHROPIC_PORT`, default 4200). `npm run start -w @airs/mock-anthropic`.

- `POST /v1/messages` (JSON or `stream: true` SSE), `POST /v1/messages/count_tokens`. Any API key accepted, never logged.
- Stateless scripted replay from `scripts/*.json`: the script whose `match` is a substring of the first user message's text is used; turn index = number of assistant messages so far. No match or past the last turn gives a generic `end_turn` text. `x-mock-scenario: <id>` forces a script.
- `startMockAnthropic({ port, scriptsDir? })` returns `{ url, close }` (port 0 for tests).
- `npm run e2e:claude` runs the real `claude` CLI against it with an isolated env.
