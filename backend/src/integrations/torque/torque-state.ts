import type { DemoSandboxAction } from "../../dto/sandbox-actions.js";

export type TorqueSyncStatus = "success" | "failed" | "credentials_missing" | "skipped";

export type TorqueFrictionEntry = {
  id: string;
  category: "broke" | "confusing" | "improved" | "docs_gap";
  text: string;
};

export type TorqueEventRow = {
  id: string;
  torque_event_name: string;
  proof_id: string | null;
  subject_id: string;
  subject_type: string;
  scenario_type: string;
  proof_status: string | null;
  points_awarded: number;
  /** True when proof_status is conformant for this emission; only these rows may add leaderboard points. */
  eligible_for_rewards: boolean;
  incentive_triggered: boolean;
  torque_sync_status: TorqueSyncStatus;
  torque_event_id: string | null;
  timestamp: string;
  proof_digest: string | null;
  anchor_status: string | null;
  seven_angle_status: string;
  error_message: string | null;
  payload: Record<string, unknown>;
  torque_http_status: number | null;
  anchor_tx_signature: string | null;
  anchor_explorer_url: string | null;
  torque_remote_body: unknown | null;
  /** True only when HTTP 2xx, response host matches configured API host, and outbound request completed. */
  verified_live_torque: boolean;
  response_duration_ms: number | null;
  response_body_preview: string | null;
  request_id: string | null;
};

export type TorqueUserRewardState = {
  user_id: string;
  /** Demo / Torque wallet identifier (defaults to user_id). */
  wallet: string;
  total_points: number;
  proof_streak: number;
  clean_proofs_completed: number;
  failures_detected: number;
  runtime_upgrades_verified: number;
  anchor_verified_count: number;
  seven_angle_completed_count: number;
  integrity_campaign_completed: boolean;
};

export type TorqueCampaignSummary = {
  campaign_name: string;
  campaign_description: string;
  torque_mode: TorqueModeLabel;
  torque_sync_status: "idle" | "syncing" | "healthy" | "degraded";
  campaign_id: string | null;
  total_custom_events_sent: number;
  total_rewarded_proofs: number;
  total_points_or_incentives: number;
  last_successful_sync: string | null;
  last_failed_sync: string | null;
  last_error_message: string | null;
  leaderboard_source: "torque_api" | "from_successful_live_syncs";
  ui_label: string;
};

type TorqueModeLabel = "live";

export type TorqueLiveDiagnostics = {
  torque_environment: "live";
  resolved_api_host: string;
  resolved_custom_event_path: string;
  /** Full POST URL without secrets (no API key in query). */
  last_outbound_url_display: string | null;
  last_request_timestamp: string | null;
  last_response_timestamp: string | null;
  last_response_duration_ms: number | null;
  last_http_status: number | null;
  last_response_body_preview: string | null;
  last_torque_event_id: string | null;
  last_request_id: string | null;
  last_failure_message: string | null;
  last_successful_verified_sync: string | null;
  invalid_host_configuration: boolean;
  roundtrip_last: {
    scenario_type: string;
    proof_generated: boolean;
    solana_anchor_confirmed: boolean;
    outbound_http_attempted: boolean;
    response_received: boolean;
    points_awarded_after_verified_success: boolean;
    at: string;
  } | null;
};

function emptyLiveDiagnostics(): TorqueLiveDiagnostics {
  return {
    torque_environment: "live",
    resolved_api_host: "",
    resolved_custom_event_path: "",
    last_outbound_url_display: null,
    last_request_timestamp: null,
    last_response_timestamp: null,
    last_response_duration_ms: null,
    last_http_status: null,
    last_response_body_preview: null,
    last_torque_event_id: null,
    last_request_id: null,
    last_failure_message: null,
    last_successful_verified_sync: null,
    invalid_host_configuration: false,
    roundtrip_last: null,
  };
}

type InternalState = {
  events: TorqueEventRow[];
  /** userId -> reward */
  rewards: Map<string, TorqueUserRewardState>;
  scenarioCompletions: Map<string, Set<DemoSandboxAction>>;
  integrityBonusGranted: Set<string>;
  friction: TorqueFrictionEntry[];
  latestPayloads: Record<string, unknown>[];
  lastSuccess: string | null;
  lastFailure: string | null;
  lastError: string | null;
  leaderboardFromRemote: boolean;
  liveDiagnostics: TorqueLiveDiagnostics;
};

const g = globalThis as unknown as { __aproofTorqueState?: InternalState };

function initialFriction(): TorqueFrictionEntry[] {
  const mk = (category: TorqueFrictionEntry["category"], text: string): TorqueFrictionEntry => ({
    id: `${category}-${Math.random().toString(36).slice(2, 9)}`,
    category,
    text,
  });
  return [
    mk("broke", "Document the exact HTTP path + body Torque expects for custom events."),
    mk("confusing", "Mapping AProof overview snapshots to Torque custom_event field names."),
    mk("improved", "AProof overview snapshot maps cleanly to retention events."),
    mk("docs_gap", "Publish OpenAPI for custom_event ingestion and leaderboard reads."),
  ];
}

function state(): InternalState {
  if (!g.__aproofTorqueState) {
    g.__aproofTorqueState = {
      events: [],
      rewards: new Map(),
      scenarioCompletions: new Map(),
      integrityBonusGranted: new Set(),
      friction: initialFriction(),
      latestPayloads: [],
      lastSuccess: null,
      lastFailure: null,
      lastError: null,
      leaderboardFromRemote: false,
      liveDiagnostics: emptyLiveDiagnostics(),
    };
  }
  return g.__aproofTorqueState;
}

export function resetTorqueStateForTests(): void {
  g.__aproofTorqueState = {
    events: [],
    rewards: new Map(),
    scenarioCompletions: new Map(),
    integrityBonusGranted: new Set(),
    friction: initialFriction(),
    latestPayloads: [],
    lastSuccess: null,
    lastFailure: null,
    lastError: null,
    leaderboardFromRemote: false,
    liveDiagnostics: emptyLiveDiagnostics(),
  };
}

export function pushTorquePayloadSnapshot(payload: Record<string, unknown>): void {
  const s = state();
  s.latestPayloads.unshift(payload);
  s.latestPayloads = s.latestPayloads.slice(0, 50);
}

export function recordTorqueSyncMeta(ok: boolean, err: string | null, at: string): void {
  const s = state();
  if (ok) {
    s.lastSuccess = at;
  } else {
    s.lastFailure = at;
    s.lastError = err;
  }
}

export function appendTorqueEvent(row: TorqueEventRow): void {
  state().events.unshift(row);
  state().events = state().events.slice(0, 200);
}

export function getTorqueEventsSnapshot(): TorqueEventRow[] {
  return [...state().events];
}

export function getLatestPayloadsSnapshot(): Record<string, unknown>[] {
  return [...state().latestPayloads];
}

export function mergeTorqueLiveDiagnostics(patch: Partial<TorqueLiveDiagnostics>): void {
  const s = state();
  s.liveDiagnostics = { ...s.liveDiagnostics, ...patch };
}

export function getTorqueLiveDiagnosticsSnapshot(): TorqueLiveDiagnostics {
  return { ...state().liveDiagnostics };
}

export function recordTorqueRoundtripLast(r: NonNullable<TorqueLiveDiagnostics["roundtrip_last"]>): void {
  state().liveDiagnostics.roundtrip_last = { ...r };
}

export function setLeaderboardFromRemote(v: boolean): void {
  state().leaderboardFromRemote = v;
}

export function getLeaderboardFromRemote(): boolean {
  return state().leaderboardFromRemote;
}

function scenarioKey(userId: string, environmentId: string, subjectId: string): string {
  return `${userId}\0${environmentId}\0${subjectId}`;
}

export function trackDemoScenarioCompletion(
  userId: string,
  environmentId: string,
  subjectId: string,
  action: DemoSandboxAction,
): { shouldGrantIntegrityBonus: boolean } {
  const s = state();
  const key = scenarioKey(userId, environmentId, subjectId);
  let set = s.scenarioCompletions.get(key);
  if (!set) {
    set = new Set();
    s.scenarioCompletions.set(key, set);
  }
  set.add(action);
  const complete =
    set.has("clean_proof") && set.has("failure") && set.has("version_update");
  if (complete && !s.integrityBonusGranted.has(key)) {
    return { shouldGrantIntegrityBonus: true };
  }
  return { shouldGrantIntegrityBonus: false };
}

export function markIntegrityBonusGranted(userId: string, environmentId: string, subjectId: string): void {
  state().integrityBonusGranted.add(scenarioKey(userId, environmentId, subjectId));
}

export function hasIntegrityBonusForSubject(
  userId: string,
  environmentId: string,
  subjectId: string,
): boolean {
  const key = scenarioKey(userId, environmentId, subjectId);
  return state().integrityBonusGranted.has(key);
}

export function getOrCreateUserRewards(userId: string): TorqueUserRewardState {
  const s = state();
  const cur = s.rewards.get(userId);
  if (cur) return cur;
  const next: TorqueUserRewardState = {
    user_id: userId,
    wallet: userId,
    total_points: 0,
    proof_streak: 0,
    clean_proofs_completed: 0,
    failures_detected: 0,
    runtime_upgrades_verified: 0,
    anchor_verified_count: 0,
    seven_angle_completed_count: 0,
    integrity_campaign_completed: false,
  };
  s.rewards.set(userId, next);
  return next;
}

export function applyPointsToUser(
  userId: string,
  delta: Partial<{
    points: number;
    clean: number;
    failure: number;
    upgrade: number;
    anchor: number;
    sevenAngle: number;
    integrity: number;
    streakDelta: number;
  }>,
): TorqueUserRewardState {
  const u = { ...getOrCreateUserRewards(userId) };
  if (!u.wallet) u.wallet = userId;
  if (delta.points) u.total_points += delta.points;
  if (delta.clean) u.clean_proofs_completed += delta.clean;
  if (delta.failure) u.failures_detected += delta.failure;
  if (delta.upgrade) u.runtime_upgrades_verified += delta.upgrade;
  if (delta.anchor) u.anchor_verified_count += delta.anchor;
  if (delta.sevenAngle) u.seven_angle_completed_count += delta.sevenAngle;
  if (delta.integrity) {
    u.integrity_campaign_completed = true;
    u.total_points += delta.integrity;
  }
  if (delta.streakDelta) u.proof_streak = Math.max(0, u.proof_streak + delta.streakDelta);
  state().rewards.set(userId, u);
  return u;
}

export function listUserRewardsForLeaderboard(): TorqueUserRewardState[] {
  return [...state().rewards.values()].sort((a, b) => b.total_points - a.total_points);
}

export function getFrictionLog(): TorqueFrictionEntry[] {
  return state().friction.map((e) => ({ ...e }));
}

export function replaceFrictionLog(entries: TorqueFrictionEntry[]): void {
  state().friction = entries.map((e) => ({
    ...e,
    id: e.id?.trim() ? e.id : `e-${Math.random().toString(36).slice(2, 10)}`,
  }));
}

export function countSuccessfulSyncs(): number {
  return state().events.filter((e) => e.torque_sync_status === "success" && e.verified_live_torque).length;
}
