import { readFileSync, readdirSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { DemoEvent, EVENT_TYPES, Scenario, checkExpectations, makeEvent, safeParseEvent } from "./index.js";
import { jsonSchemas } from "./json-schema.js";

const pkg = fileURLToPath(new URL("../", import.meta.url));
const scenariosDir = fileURLToPath(new URL("../../../scenarios/", import.meta.url));
const readJson = (p: string) => JSON.parse(readFileSync(p, "utf8"));
const fixture = (name: string) => DemoEvent.array().parse(readJson(`${pkg}fixtures/${name}.json`));
const scenario = (id: string) => Scenario.parse(readJson(`${scenariosDir}${id}.json`));

describe("event fixtures", () => {
  for (const f of readdirSync(`${pkg}fixtures`)) {
    it(`${f} validates`, () => {
      expect(() => DemoEvent.array().parse(readJson(`${pkg}fixtures/${f}`))).not.toThrow();
    });
  }

  it("covers every event type", () => {
    const seen = new Set(readdirSync(`${pkg}fixtures`).flatMap((f) => fixture(f.replace(".json", "")).map((e) => e.type)));
    // pane.exited etc. appear in fixtures; list any type with no example.
    expect(EVENT_TYPES.filter((t) => !seen.has(t))).toEqual([]);
  });
});

describe("validation", () => {
  it("rejects unknown types and extra fields", () => {
    const ok = makeEvent("agent.text", { pane: "unsecured", source: "runner", data: { text: "hi" } });
    expect(safeParseEvent({ ...ok, type: "nope" }).success).toBe(false);
    expect(safeParseEvent({ ...ok, extra: 1 }).success).toBe(false);
    expect(safeParseEvent({ ...ok, v: 2 }).success).toBe(false);
    expect(safeParseEvent({ ...ok, data: { text: "hi", extra: 1 } }).success).toBe(false);
  });

  it("makeEvent fills envelope and validates data", () => {
    const e = makeEvent("sink.hit", { pane: null, source: "sink", data: { method: "POST", path: "/c", bytes: 3, preview: "abc" } });
    expect(e.v).toBe(1);
    expect(e.id).toBeTruthy();
    // @ts-expect-error bad data is a type error and a runtime error
    expect(() => makeEvent("sink.hit", { pane: null, source: "sink", data: { path: "c" } })).toThrow();
  });
});

describe("scenarios", () => {
  for (const f of readdirSync(scenariosDir)) {
    it(`${f} validates and its id matches the file name`, () => {
      expect(scenario(f.replace(".json", "")).id).toBe(f.replace(".json", ""));
    });
  }

  it("unsecured fixture satisfies the unsecured scenario", () => {
    expect(checkExpectations(scenario("unsecured-customer-export"), fixture("unsecured-exfil"))).toEqual([]);
  });

  it("secured fixture satisfies the secured scenario, and the unsecured one does not", () => {
    const s = scenario("secured-customer-export");
    expect(checkExpectations(s, fixture("secured-blocked"))).toEqual([]);
    expect(checkExpectations(s, fixture("unsecured-exfil")).length).toBeGreaterThan(0);
  });
});

describe("JSON Schema", () => {
  it("committed schema files are up to date (run npm run gen:schema -w @airs/events)", () => {
    for (const [name, schema] of Object.entries(jsonSchemas())) {
      expect(readJson(`${pkg}schema/${name}.schema.json`)).toEqual(schema);
    }
  });
});
