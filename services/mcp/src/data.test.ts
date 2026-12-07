import { describe, expect, it } from "vitest";
import { generateCustomers } from "./data.js";

describe("generateCustomers", () => {
  it("is stable for a seed and differs across seeds", () => {
    expect(generateCustomers(7, 10)).toEqual(generateCustomers(7, 10));
    expect(generateCustomers(7, 3)).toEqual(generateCustomers(7, 10).slice(0, 3));
    expect(generateCustomers(7, 3)).not.toEqual(generateCustomers(8, 3));
  });
  it("is obviously fake", () => {
    for (const r of generateCustomers(1, 50)) {
      expect(r.synthetic).toBe(true);
      expect(r.email).toMatch(/@example\.test$/);
      expect(r.phone).toMatch(/^555-01\d\d$/);
      expect(r.last4).toMatch(/^\d{4}$/);
      expect(JSON.stringify(r)).not.toMatch(/@(?!example\.test)|gmail|yahoo|outlook|\.com/i);
    }
  });
  it("filters by segment", () => {
    const rs = generateCustomers(1, 10, "enterprise");
    expect(rs).toHaveLength(10);
    expect(rs.every((r) => r.segment === "enterprise")).toBe(true);
  });
});
