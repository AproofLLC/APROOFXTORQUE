import type { ProofEngineMode } from "./proof-engine-types.js";

/**
 * Public contract for proof outcomes. The proprietary engine lives behind
 * {@link RemoteProofEngineAdapter} or is simulated with {@link PublicDemoProofEngineAdapter}.
 */
export type ProofEngineAdapter = {
  readonly mode: ProofEngineMode;
  readonly publicDescription: string;

  runScenario(input: {
    scenarioKey: string;
    organizationId?: string;
    environmentId?: string;
    subjectId?: string;
    context?: Record<string, unknown>;
  }): Promise<unknown>;

  getSubjectOverview(input: {
    subjectId: string;
    organizationId: string;
    environmentId: string;
  }): Promise<unknown | null>;

  getProofs(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown>;

  getProofById(input: {
    proofId: string;
    organizationId: string;
    environmentId: string;
  }): Promise<unknown | null>;

  getEvents(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown>;

  getFailures(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown>;

  getTraceability(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown>;

  getBaselines(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown>;
};
