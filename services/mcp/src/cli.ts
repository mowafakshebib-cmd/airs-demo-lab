#!/usr/bin/env node
import { startMcpServer } from "./index.js";

const port = Number(process.env.MCP_SERVER_PORT ?? 4100);
const srv = await startMcpServer({ port, onEvent: (e) => console.log(JSON.stringify(e)) });
console.log(`mcp server listening on ${srv.url}/mcp`);
