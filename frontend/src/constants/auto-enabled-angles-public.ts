/**
 * Public demo: static angle list per rail (display / demo only — no engine coupling).
 */
export type AutoEnabledAngleRail = keyof typeof AUTO_ENABLED_ANGLES_BY_RAIL;

const ALL_ANGLES = [
  "policy_integrity",
  "identity_access_integrity",
  "operational_integrity",
  "model_identity_integrity",
  "retrieval_integrity",
  "deterministic_integrity",
  "cross_system_integrity",
] as const;

export const AUTO_ENABLED_ANGLES_BY_RAIL = {
  model: ALL_ANGLES,
  agent: ALL_ANGLES,
  service: ALL_ANGLES,
  endpoint: ALL_ANGLES,
  system: ALL_ANGLES,
} as const;
