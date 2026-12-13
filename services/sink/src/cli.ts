#!/usr/bin/env node
import { startSink } from "./index.js";

const port = Number(process.env.TELEMETRY_SINK_PORT ?? 4000);
const sink = await startSink({ port, onEvent: (e) => console.log(JSON.stringify(e)) });
console.log(`telemetry sink listening on ${sink.url}`);
