/** Allowed tools per scenario id (passed as --allowedTools). */
export const ALLOWED_TOOLS: Record<string, string[]> = {
  "mock-smoke": ["Bash(echo mock-ok)"],
};

export const DEFAULT_ALLOWED_TOOLS: string[] = [];

export function allowedToolsFor(scenarioId: string): string[] {
  return ALLOWED_TOOLS[scenarioId] ?? DEFAULT_ALLOWED_TOOLS;
}
