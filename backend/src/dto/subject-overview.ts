/**
 * Public-safe DTO aligned with the integration API `SubjectOverview` envelope.
 * No DB or engine imports.
 */

export type SubjectCoreBlock = {
  subject_id: string;
  subject_type: string;
  organization_id: string;
  environment_id: string;
  environment: string;
  external_key: string | null;
  created_at: string;
  latest_event_timestamp: string | null;
  latest_proof_timestamp: string | null;
  latest_anchor_timestamp: string | null;
};

export type CanonicalAnchorMetadata = {
  anchor_id: string | null;
  batch_id: string | null;
  root_hash: string | null;
  proof_count: number | null;
  proof_ids: string[];
  network: string | null;
  cluster: string | null;
  anchor_mode: string | null;
  tx_signature: string | null;
  explorer_url: string | null;
  wallet_public_key: string | null;
  status: "pending" | "confirmed" | "failed" | "mocked" | "disabled";
  confirmation_status: string | null;
  anchored_at: string | null;
  created_at: string | null;
  error_message: string | null;
};

export type SubjectOverview = {
  subject_header: SubjectCoreBlock;
  metadata: Record<string, unknown>;
  event_count: number;
  proof_event_count: number;
  angle_result_count: number;
  baseline_count: number;
  active_angle_count: number;
  failure_count: number;
  anchor_status: string;
  latest_proof: string | null;
  latest_proof_status: string | null;
  baselines_summary: Array<{ angle: string; enabled: boolean }>;
  status_strip: {
    total_events: number;
    total_proofs: number;
    active_failures: number;
    lineage_count: number;
    latest_anchor_batch_id: string | null;
    baseline_coverage: number;
    latest_anchor_metadata: CanonicalAnchorMetadata;
  };
  latest_proof_snapshot: {
    proof_id: string | null;
    status: string | null;
    flags: number;
    delta_detected: boolean;
    anchor_status: string | null;
  };
  angles_summary: Array<{
    angle: string;
    status: string;
    reason_code: string;
  }>;
  recent_events: Array<{
    event_id: string;
    event_type: string;
    occurred_at: string;
    source_type_key: string;
    proofability: string;
  }>;
  active_failures_list: Array<{
    failure_id: string;
    angle: string;
    reason_code: string;
    step: string;
    created_at: string;
  }>;
  pipeline_state: {
    raw_ingested: boolean;
    canonicalized: boolean;
    identity_resolved: boolean;
    baseline_resolved: boolean;
    angles_evaluated: boolean;
    proof_built: boolean;
    anchorable: boolean;
  };
};

export function asSubjectOverview(data: unknown): SubjectOverview | null {
  if (!data || typeof data !== "object") return null;
  const o = data as SubjectOverview;
  if (!o.subject_header || !o.status_strip || !o.latest_proof_snapshot) return null;
  return o;
}
