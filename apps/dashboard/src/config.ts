import { existsSync } from "node:fs";
import type { PaneConfig } from "./env.js";

type Env = Record<string, string | undefined>;

/** Load .env (if present) into process.env using Node's built-in loader. Call once from the CLI. */
export function loadDotEnv(file = ".env"): void {
  if (existsSync(file)) process.loadEnvFile(file);
}

export function loadConfig(env: Env): PaneConfig {
  const mock = env.MOCK_ANTHROPIC_URL || undefined;
  return {
    path: env.PATH ?? "",
    unsecuredKey: env.DEMO_UNSECURED_ANTHROPIC_API_KEY ?? "",
    gatewayBaseUrl: env.GATEWAY_BASE_URL ?? "",
    gatewayApiKey: env.GATEWAY_API_KEY ?? "",
    gatewayHeaders: env.GATEWAY_CUSTOM_HEADERS || undefined,
    modelDefault: env.DEMO_MODEL_DEFAULT ?? "",
    modelSmallFast: env.DEMO_MODEL_SMALL_FAST ?? "",
    mockAnthropicUrl: mock,
    port: Number(env.DASHBOARD_PORT) || 3000,
  };
}
