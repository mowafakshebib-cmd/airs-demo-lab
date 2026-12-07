# AIRS Demo Lab

A local, two-page demo that compares an **unsecured** Claude Code agent with one **secured by Palo Alto Networks Prisma AIRS**: AI Gateway, AIRS runtime inspection, Agentic Identity, and Cortex Agentic Endpoint Security (AES).

All data is synthetic, and every mock target runs on localhost. See [docs/PLAN.md](docs/PLAN.md) for the architecture and [CLAUDE.md](CLAUDE.md) for the project rules.

> Status: scaffolding. Implementation is tracked in GitHub Issues.

## Setup (once the code lands)
1. `cp .env.example .env` and fill in your own values. Never commit `.env`.
2. Use the Node version in `.nvmrc`, then run `npm ci`.
3. Start the self-hosted AI Gateway (instructions to come in `docs/gateway.md`).
4. `npm run demo`

## License
MIT
