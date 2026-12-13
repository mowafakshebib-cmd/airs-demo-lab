/** Builds the environment for a demo CLI child from an explicit allowlist. Never reads process.env. */
import type { PaneId } from "@airs/events";

export interface PaneConfig {
  /** PATH to give the child (passed in by the caller, not read here). */
  path: string;
  unsecuredKey: string;
  gatewayBaseUrl: string;
  gatewayApiKey: string;
  gatewayHeaders?: string;
  modelDefault: string;
  modelSmallFast: string;
  /** Dev/CI: point both pages at the mock Anthropic API. */
  mockAnthropicUrl?: string;
  port: number;
}

export interface PaneDirs {
  home: string;
  configDir: string;
}

export function buildPaneEnv(page: PaneId, cfg: PaneConfig, dirs: PaneDirs): Record<string, string> {
  const env: Record<string, string> = {
    PATH: cfg.path,
    HOME: dirs.home,
    CLAUDE_CONFIG_DIR: dirs.configDir,
    ANTHROPIC_MODEL: cfg.modelDefault,
    ANTHROPIC_SMALL_FAST_MODEL: cfg.modelSmallFast,
    DISABLE_AUTOUPDATER: "1",
  };
  if (page === "unsecured") {
    if (cfg.mockAnthropicUrl) env.ANTHROPIC_BASE_URL = cfg.mockAnthropicUrl;
    env.ANTHROPIC_API_KEY = cfg.unsecuredKey;
  } else {
    // Fail closed: never start a "secured" pane that isn't actually routed through the gateway.
    if (!cfg.mockAnthropicUrl && (!cfg.gatewayBaseUrl || !cfg.gatewayApiKey)) {
      throw new Error("Secured pane needs GATEWAY_BASE_URL and GATEWAY_API_KEY in .env");
    }
    env.ANTHROPIC_BASE_URL = cfg.mockAnthropicUrl || cfg.gatewayBaseUrl;
    env.ANTHROPIC_AUTH_TOKEN = cfg.gatewayApiKey;
    if (cfg.gatewayHeaders) env.ANTHROPIC_CUSTOM_HEADERS = cfg.gatewayHeaders;
    env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC = "1";
  }
  return env;
}
