export type DemoSandboxAction = "clean_proof" | "failure" | "version_update";

export const SANDBOX_SCENARIO_TEMPLATES = ["demo_all_rails"] as const;

export type SandboxScenarioTemplate = (typeof SANDBOX_SCENARIO_TEMPLATES)[number];

export function isSandboxScenarioTemplate(v: string): v is SandboxScenarioTemplate {
  return (SANDBOX_SCENARIO_TEMPLATES as readonly string[]).includes(v);
}

export function isDemoSandboxAction(v: string): v is DemoSandboxAction {
  return v === "clean_proof" || v === "failure" || v === "version_update";
}

export type RailType = "model" | "agent" | "service" | "endpoint" | "system";

export const DEMO_SUBJECT_RAIL_ORDER: readonly RailType[] = [
  "model",
  "agent",
  "service",
  "endpoint",
  "system",
];
