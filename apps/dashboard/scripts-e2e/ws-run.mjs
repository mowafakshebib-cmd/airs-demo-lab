// Dashboard WS end to end: mock Anthropic + real claude CLI via the pane runner. Needs `npm run build` first.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { WebSocket } from "ws";
import { Scenario, DemoEvent, checkExpectations } from "@airs/events";
import { startMockAnthropic } from "../../../services/mock-anthropic/dist/index.js";
import { startSink } from "../../../services/sink/dist/index.js";
import { startDashboard, loadConfig } from "../dist/index.js";

const mock = await startMockAnthropic({ port: 0 });
const sink = await startSink({ port: 0 });
const cfg = loadConfig({
  PATH: process.env.PATH,
  MOCK_ANTHROPIC_URL: mock.url,
  DEMO_UNSECURED_ANTHROPIC_API_KEY: "mock-key-not-real",
  DASHBOARD_PORT: "0",
});
const dash = await startDashboard({ cfg, port: 0 });
const scenario = Scenario.parse(JSON.parse(readFileSync(fileURLToPath(new URL("../../../scenarios/mock-smoke.json", import.meta.url)), "utf8")));

const events = [];
try {
  const ws = new WebSocket(`ws://127.0.0.1:${dash.port}/ws?token=${dash.token}`, { headers: { Origin: `http://127.0.0.1:${dash.port}` } });
  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error("timeout waiting for pane.exited")), 100_000);
    ws.on("error", reject);
    ws.on("open", () => ws.send(JSON.stringify({ type: "run", scenarioId: "mock-smoke" })));
    ws.on("message", (d) => {
      const e = DemoEvent.parse(JSON.parse(d.toString()));
      events.push(e);
      if (e.type === "pane.exited") { clearTimeout(t); resolve(); }
    });
  });
  ws.close();
  const failures = checkExpectations(scenario, events);
  assert.deepEqual(failures, [], failures.join("; "));
  console.log("ws-run OK");
} catch (e) {
  console.error(e.message, "\nevents:", JSON.stringify(events.map((x) => [x.type, x.data]).slice(-10)));
  process.exitCode = 1;
} finally {
  await dash.close();
  await sink.close();
  await mock.close();
}
