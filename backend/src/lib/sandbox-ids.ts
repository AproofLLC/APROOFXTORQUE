import type { RailType } from "../dto/sandbox-actions.js";
import { DEMO_SUBJECT_RAIL_ORDER } from "../dto/sandbox-actions.js";
import { deterministicUuidFromSeed } from "./deterministic-uuid.js";

const DEMO_TEMPLATE = "demo_all_rails";

export { DEMO_SUBJECT_RAIL_ORDER };

function demoSubjectPart(rail: RailType): string {
  return `subject-${rail}`;
}

export function demoSandboxSubjectId(environmentId: string, rail: RailType): string {
  return deterministicUuidFromSeed(`aproof.sandbox|${environmentId}|${DEMO_TEMPLATE}|${demoSubjectPart(rail)}`);
}

export function buildSubjectIdsByRail(environmentId: string): {
  subject_ids_by_rail: Record<string, string>;
  primary_subject_id: string;
  subject_ids: string[];
} {
  const subject_ids_by_rail: Record<string, string> = {};
  for (const rail of DEMO_SUBJECT_RAIL_ORDER) {
    subject_ids_by_rail[rail] = demoSandboxSubjectId(environmentId, rail);
  }
  const primary_subject_id = subject_ids_by_rail.model!;
  const subject_ids = DEMO_SUBJECT_RAIL_ORDER.map((r) => subject_ids_by_rail[r]!);
  return { subject_ids_by_rail, primary_subject_id, subject_ids };
}
