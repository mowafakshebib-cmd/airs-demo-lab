import { defineConfig } from "vitest/config";

export default defineConfig({
  test: { include: ["{packages,services,apps}/*/src/**/*.test.ts"] },
});
