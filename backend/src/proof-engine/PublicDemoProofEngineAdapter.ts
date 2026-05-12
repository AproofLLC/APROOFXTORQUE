import type { ProofEngineAdapter } from "./ProofEngineAdapter.js";
import type { SubjectOverview } from "../dto/subject-overview.js";
import { PRODUCT_ANGLE_NAMES } from "../dto/product-angles.js";
import { getFixtureDemoAction } from "../lib/fixture-target-store.js";

/**
 * **Public fixture mode — not the production AProof engine.**
 * Static/demo overview shapes for UI and Torque wiring when no private engine API is configured.
 */
export class PublicDemoProofEngineAdapter implements ProofEngineAdapter {
  static readonly DISCLAIMER =
    "Public fixture mode — not the production AProof engine. Sample outcomes only; use APROOF_ENGINE_API_URL for real proofs.";

  readonly mode = "public_fixture" as const;
  readonly publicDescription = PublicDemoProofEngineAdapter.DISCLAIMER;

  async runScenario(input: {
    scenarioKey: string;
    organizationId?: string;
    environmentId?: string;
    subjectId?: string;
    context?: Record<string, unknown>;
  }): Promise<unknown> {
    return {
      ok: true,
      mode: this.mode,
      disclaimer: PublicDemoProofEngineAdapter.DISCLAIMER,
      scenarioKey: input.scenarioKey,
      message:
        "Fixture adapter acknowledges scenario request. Overview data is synthetic unless you configure APROOF_ENGINE_API_URL for the private engine API.",
    };
  }

  async getSubjectOverview(input: {
    subjectId: string;
    organizationId: string;
    environmentId: string;
  }): Promise<SubjectOverview | null> {
    const targeted = getFixtureDemoAction(input.subjectId);
    const aggregateStatus: "conformant" | "violated" =
      targeted === "failure" ? "violated" : "conformant";
    return minimalFixtureOverview(
      input.subjectId,
      input.organizationId,
      input.environmentId,
      aggregateStatus,
    );
  }

  async getProofs(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    return { items: [], fixture: true, subject_id: input.subjectId };
  }

  async getProofById(input: {
    proofId: string;
    organizationId: string;
    environmentId: string;
  }): Promise<unknown | null> {
    return {
      proof_id: input.proofId,
      proof_status: "conformant",
      proof_digest: "demo_fixture_digest_not_cryptographic",
      fixture: true,
    };
  }

  async getEvents(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    return { items: [], fixture: true, subject_id: input.subjectId };
  }

  async getFailures(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    return { items: [], fixture: true, subject_id: input.subjectId };
  }

  async getTraceability(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    return { lineage: [], fixture: true, subject_id: input.subjectId };
  }

  async getBaselines(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    return { baselines: [], fixture: true, subject_id: input.subjectId };
  }
}

function anglesAllPass(): SubjectOverview["angles_summary"] {
  return PRODUCT_ANGLE_NAMES.map((angle) => ({
    angle,
    status: "pass",
    reason_code: "OK",
  }));
}

function minimalFixtureOverview(
  subjectId: string,
  organizationId: string,
  environmentId: string,
  aggregateStatus: "conformant" | "violated",
): SubjectOverview {
  const now = new Date().toISOString();
  return {
    subject_header: {
      subject_id: subjectId,
      subject_type: "model",
      organization_id: organizationId,
      environment_id: environmentId,
      environment: "demo-fixture",
      external_key: null,
      created_at: now,
      latest_event_timestamp: now,
      latest_proof_timestamp: now,
      latest_anchor_timestamp: now,
    },
    metadata: { fixture: true, disclaimer: PublicDemoProofEngineAdapter.DISCLAIMER },
    event_count: 1,
    proof_event_count: 1,
    angle_result_count: 7,
    baseline_count: 0,
    active_angle_count: 7,
    failure_count: aggregateStatus === "violated" ? 1 : 0,
    anchor_status: "confirmed",
    latest_proof: "demo-proof",
    latest_proof_status: aggregateStatus,
    baselines_summary: [],
    status_strip: {
      total_events: 1,
      total_proofs: 1,
      active_failures: aggregateStatus === "violated" ? 1 : 0,
      lineage_count: 0,
      latest_anchor_batch_id: null,
      baseline_coverage: 0,
      latest_anchor_metadata: {
        anchor_id: "demo-anchor",
        batch_id: "demo-batch",
        root_hash: "demo-root",
        proof_count: 1,
        proof_ids: [],
        network: "solana-devnet",
        cluster: "devnet",
        anchor_mode: "solana-devnet",
        tx_signature: "demo_fixture_tx_signature_not_on_chain",
        explorer_url:
          "https://explorer.solana.com/tx/demo_fixture_tx_signature_not_on_chain?cluster=devnet",
        wallet_public_key: "DemoFixture11111111111111111111111111111111",
        status: "confirmed",
        confirmation_status: null,
        anchored_at: now,
        created_at: now,
        error_message: null,
      },
    },
    latest_proof_snapshot: {
      proof_id: "00000000-0000-4000-8000-00000000demo",
      status: aggregateStatus,
      flags: aggregateStatus === "violated" ? 1 : 0,
      delta_detected: aggregateStatus === "violated",
      anchor_status: "confirmed",
    },
    angles_summary: anglesAllPass(),
    recent_events: [
      {
        event_id: "00000000-0000-4000-8000-00000000evt1",
        event_type: "demo.fixture",
        occurred_at: now,
        source_type_key: "fixture",
        proofability: "proofable",
      },
    ],
    active_failures_list:
      aggregateStatus === "violated"
        ? [
            {
              failure_id: "00000000-0000-4000-8000-00000000fail",
              angle: "policy_integrity",
              reason_code: "DEMO_FIXTURE_VIOLATION",
              step: "fixture",
              created_at: now,
            },
          ]
        : [],
    pipeline_state: {
      raw_ingested: true,
      canonicalized: true,
      identity_resolved: true,
      baseline_resolved: true,
      angles_evaluated: true,
      proof_built: true,
      anchorable: true,
    },
  };
}
