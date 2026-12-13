#!/usr/bin/env node
import { loadConfig, loadDotEnv } from "./config.js";
import { startDashboard } from "./server.js";

loadDotEnv();
const d = await startDashboard({ cfg: loadConfig(process.env) });
console.log(`Dashboard: ${d.url}`);
