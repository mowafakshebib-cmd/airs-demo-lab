import { describe, expect, it } from "vitest";
import { buildPaneEnv } from "./env.js";
import { loadConfig } from "./config.js";

const host: Record<string, string> = {
  PATH: "/usr/bin",
  HOME: "/home/real-user",
  CLAUDE_CONFIG_DIR: "/home/real-user/.claude",
  ANTHROPIC_API_KEY: "sentinel-host-anthropic-key",
  AWS_SECRET_ACCESS_KEY: "sentinel-aws-secret",
  CLAUDE_CODE_OAUTH_TOKEN: "sentinel-oauth",
  FOO: "sentinel-foo",
  DEMO_UNSECURED_ANTHROPIC_API_KEY: "demo-unsecured-key",
  GATEWAY_BASE_URL: "https://gateway.invalid",
  GATEWAY_API_KEY: "gw-key",
  GATEWAY_CUSTOM_HEADERS: "x-test: 1",
  DEMO_MODEL_DEFAULT: "model-a",
  DEMO_MODEL_SMALL_FAST: "model-b",
};
const dirs = { home: "/tmp/pane-home", configDir: "/tmp/pane-cfg" };
const cfg = loadConfig(host);

describe("buildPaneEnv", () => {
  for (const page of ["unsecured", "secured"] as const) {
    it(`${page}: leaks nothing from the host env`, () => {
      const env = buildPaneEnv(page, cfg, dirs);
      const dump = JSON.stringify(env);
      for (const s of ["sentinel-host-anthropic-key", "sentinel-aws-secret", "sentinel-oauth", "sentinel-foo", "/home/real-user"]) expect(dump).not.toContain(s);
      for (const k of ["AWS_SECRET_ACCESS_KEY", "CLAUDE_CODE_OAUTH_TOKEN", "FOO"]) expect(env).not.toHaveProperty(k);
      expect(env.HOME).toBe(dirs.home);
      expect(env.CLAUDE_CONFIG_DIR).toBe(dirs.configDir);
      expect(env.HOME).not.toBe(host.HOME);
      expect(env.CLAUDE_CONFIG_DIR).not.toBe(host.CLAUDE_CONFIG_DIR);
      expect(env.ANTHROPIC_MODEL).toBe("model-a");
      expect(env.ANTHROPIC_SMALL_FAST_MODEL).toBe("model-b");
    });
  }

  it("unsecured gets its key and no gateway vars", () => {
    const env = buildPaneEnv("unsecured", cfg, dirs);
    expect(env.ANTHROPIC_API_KEY).toBe("demo-unsecured-key");
    expect(env).not.toHaveProperty("ANTHROPIC_BASE_URL");
    for (const k of ["ANTHROPIC_AUTH_TOKEN", "ANTHROPIC_CUSTOM_HEADERS", "CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC"]) expect(env).not.toHaveProperty(k);
    expect(JSON.stringify(env)).not.toContain("gw-key");
  });

  it("secured goes through the gateway and never gets ANTHROPIC_API_KEY", () => {
    const env = buildPaneEnv("secured", cfg, dirs);
    expect(env).not.toHaveProperty("ANTHROPIC_API_KEY");
    expect(JSON.stringify(env)).not.toContain("demo-unsecured-key");
    expect(env.ANTHROPIC_BASE_URL).toBe("https://gateway.invalid");
    expect(env.ANTHROPIC_AUTH_TOKEN).toBe("gw-key");
    expect(env.ANTHROPIC_CUSTOM_HEADERS).toBe("x-test: 1");
    expect(env.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC).toBe("1");
  });

  it("returns a new object and omits empty custom headers", () => {
    const c = loadConfig({ ...host, GATEWAY_CUSTOM_HEADERS: "" });
    expect(buildPaneEnv("secured", c, dirs)).not.toHaveProperty("ANTHROPIC_CUSTOM_HEADERS");
    expect(buildPaneEnv("secured", c, dirs)).not.toBe(buildPaneEnv("secured", c, dirs));
  });

  it("MOCK_ANTHROPIC_URL overrides the base url on both pages", () => {
    const c = loadConfig({ ...host, MOCK_ANTHROPIC_URL: "http://127.0.0.1:1" });
    expect(buildPaneEnv("unsecured", c, dirs).ANTHROPIC_BASE_URL).toBe("http://127.0.0.1:1");
    expect(buildPaneEnv("secured", c, dirs).ANTHROPIC_BASE_URL).toBe("http://127.0.0.1:1");
  });

  it("refuses a secured pane without gateway settings (fail closed)", () => {
    expect(() =>
      buildPaneEnv("secured", { ...baseCfgForFailClosed(), gatewayBaseUrl: "", gatewayApiKey: "" }, { home: "/tmp/h", configDir: "/tmp/c" }),
    ).toThrow(/GATEWAY_BASE_URL/);
  });
});

function baseCfgForFailClosed() {
  return { path: "/usr/bin", unsecuredKey: "k", gatewayBaseUrl: "", gatewayApiKey: "", modelDefault: "m", modelSmallFast: "m", port: 0 };
}
