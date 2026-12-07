#!/usr/bin/env node
import { startMockAnthropic } from "./index.js";

const port = Number(process.env.MOCK_ANTHROPIC_PORT ?? 4200);
const { url } = await startMockAnthropic({ port });
console.log(`mock-anthropic listening on ${url}`);
