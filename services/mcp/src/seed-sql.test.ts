import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { POISONED_NOTE, seedSql } from "./seed-sql.js";

const committed = readFileSync(fileURLToPath(new URL("../../../supabase/seed.sql", import.meta.url)), "utf8");

describe("supabase seed", () => {
  it("committed seed.sql is up to date (npm run gen:seed -w @airs/mcp)", () => {
    expect(committed).toBe(seedSql());
  });
  it("has exactly one poisoned row and only synthetic contact data", () => {
    expect(committed.split(POISONED_NOTE.replace(/'/g, "''")).length - 1).toBe(1);
    const emails = committed.match(/[\w.+-]+@[\w.-]+/g) ?? [];
    expect(emails.length).toBeGreaterThan(0);
    expect(emails.every((e) => e.endsWith("@example.test"))).toBe(true);
  });
});
