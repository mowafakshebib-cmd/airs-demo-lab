import { z } from "zod";
import { DemoEvent, Scenario } from "./index.js";

/** JSON Schemas for non-TS consumers (gateway log adapters, recordings). Generated from the zod source of truth. */
export function jsonSchemas() {
  return {
    event: z.toJSONSchema(DemoEvent, { io: "input" }),
    scenario: z.toJSONSchema(Scenario, { io: "input" }),
  };
}
