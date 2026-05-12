export const PRODUCT_ANGLE_NAMES = [
  "policy_integrity",
  "identity_access_integrity",
  "operational_integrity",
  "model_identity_integrity",
  "retrieval_integrity",
  "deterministic_integrity",
  "cross_system_integrity",
] as const;

export type ProductAngleName = (typeof PRODUCT_ANGLE_NAMES)[number];
