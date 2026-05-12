import type { SubjectOverview } from "../../dto/subject-overview.js";
import type { DemoSandboxAction } from "../../dto/sandbox-actions.js";
import { PRODUCT_ANGLE_NAMES } from "../../dto/product-angles.js";
import {
  getTorqueConfigViolation,
  getTorqueRuntimeConfig,
  formatTorqueConfigViolationMessage,
  liveTorqueCredentialsConfigured,
  TORQUE_LIVE_CREDENTIALS_ERROR,
  validateLiveTorqueApiBaseUrl,
  TORQUE_INVALID_HOST_MESSAGE,
  isTorqueIngestApiBaseUrl,
  type TorqueRuntimeConfig,
} from "./torque-env.js";
import {
  appendTorqueEvent,
  applyPointsToUser,
  getLatestPayloadsSnapshot,
  getTorqueEventsSnapshot,
  getOrCreateUserRewards,
  listUserRewardsForLeaderboard,
  pushTorquePayloadSnapshot,
  recordTorqueSyncMeta,
  trackDemoScenarioCompletion,
  markIntegrityBonusGranted,
  type TorqueCampaignSummary,
  type TorqueEventRow,
  type TorqueFrictionEntry,
  type TorqueLiveDiagnostics,
  type TorqueSyncStatus,
  type TorqueUserRewardState,
  getFrictionLog,
  replaceFrictionLog,
  countSuccessfulSyncs,
  setLeaderboardFromRemote,
  getLeaderboardFromRemote,
  mergeTorqueLiveDiagnostics,
  getTorqueLiveDiagnosticsSnapshot,
  recordTorqueRoundtripLast,
} from "./torque-state.js";
import { normalizeTorqueUserId } from "./torque-user-id.js";

export type TorqueCustomEventPayload = {
  event_name: string;
  user_id: string;
  wallet: string;
  subject_id: string;
  subject_type: string;
  proof_id: string | null;
  proof_digest: string | null;
  scenario_type: string;
  proof_status: string | null;
  anchor_status: string | null;
  solana_cluster: string;
  anchor_tx_signature: string;
  anchor_explorer_url: string;
  seven_angle_status: string;
  points_awarded: number;
  /** When true, this emission may increment session leaderboard totals if live sync succeeds. */
  eligible_for_rewards: boolean;
  timestamp: string;
  environment: string;
  torque_environment: "live";
  source: "aproof";
};

export type MappedTorqueEmission = {
  event_name: string;
  points_awarded: number;
  /** True only when `proof_status` is conformant for this snapshot (integrity-aligned progression). */
  eligible_for_rewards: boolean;
};

const CAMPAIGN_NAME = "AProof Integrity Campaign";
const CAMPAIGN_DESCRIPTION =
  "AProof converts deterministic proof activity into Torque-powered growth events.";

function joinUrl(base: string, path: string): string {
  const b = base.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}

const RESPONSE_BODY_PREVIEW_MAX = 480;

function previewResponseText(text: string): string {
  const t = text.replace(/\s+/g, " ").trim();
  return t.length <= RESPONSE_BODY_PREVIEW_MAX ? t : `${t.slice(0, RESPONSE_BODY_PREVIEW_MAX)}…`;
}

function logTorqueLiveDiagnostic(event: Record<string, unknown>): void {
  console.info("[aproof:torque:live]", JSON.stringify(event));
}

function isNonConformantStatus(status: string | null | undefined): boolean {
  const s = (status ?? "").trim().toLowerCase();
  return s === "failed" || s === "violated" || s === "unproofable";
}

/**
 * Leaderboard / Torque `points_awarded` eligibility: overview aggregate status must be exactly conformant
 * (see `overview-read-model`: good proofs surface as `"conformant"`, not product_proof `"verified"`).
 */
export function isProofStatusRewardEligible(status: string | null | undefined): boolean {
  return (status ?? "").trim().toLowerCase() === "conformant";
}

/**
 * Single place to finalize points + eligibility before payload snapshot, HTTP, ingest body, rows, and ledger.
 */
export function applyIntegrityRewardGate(
  proofStatus: string | null | undefined,
  em: MappedTorqueEmission,
): { points_awarded: number; eligible_for_rewards: boolean } {
  if (em.event_name === "aproof.failure_detected") {
    return { points_awarded: 0, eligible_for_rewards: false };
  }
  if (!isProofStatusRewardEligible(proofStatus)) {
    return { points_awarded: 0, eligible_for_rewards: false };
  }
  return { points_awarded: em.points_awarded, eligible_for_rewards: em.eligible_for_rewards };
}

/** Confirmed Solana devnet anchor with a real transaction signature (no mocked / pending). */
export function isSolanaDevnetAnchorConfirmed(overview: SubjectOverview): boolean {
  const m = overview.status_strip.latest_anchor_metadata;
  if (!m || m.status !== "confirmed") return false;
  if ((m.anchor_mode ?? "").trim() !== "solana-devnet") return false;
  return Boolean((m.tx_signature ?? "").trim().length > 0);
}

export function deriveSevenAngleStatus(
  angles: SubjectOverview["angles_summary"],
): "complete" | "partial" | "failed" | "unknown" {
  if (!Array.isArray(angles) || angles.length === 0) return "unknown";
  const byName = new Map(angles.map((a) => [a.angle, a.status]));
  let anyFail = false;
  let anyUnknown = false;
  for (const name of PRODUCT_ANGLE_NAMES) {
    const st = (byName.get(name) ?? "").toLowerCase();
    if (st === "fail" || st === "failed") anyFail = true;
    if (!st || st === "unknown") anyUnknown = true;
  }
  if (anyFail) return "failed";
  const allPassOrNa = PRODUCT_ANGLE_NAMES.every((name) => {
    const st = (byName.get(name) ?? "").toLowerCase();
    return st === "pass" || st === "not_applicable";
  });
  if (allPassOrNa) return "complete";
  if (anyUnknown) return "unknown";
  return "partial";
}

function anchorPayloadFields(overview: SubjectOverview): {
  anchor_status: string | null;
  solana_cluster: string;
  anchor_tx_signature: string;
  anchor_explorer_url: string;
} {
  const m = overview.status_strip.latest_anchor_metadata;
  const confirmed = isSolanaDevnetAnchorConfirmed(overview);
  const tx = confirmed ? (m.tx_signature ?? "").trim() : "";
  const explorer = confirmed ? (m.explorer_url ?? "").trim() : "";
  return {
    anchor_status: overview.latest_proof_snapshot.anchor_status ?? overview.anchor_status ?? null,
    solana_cluster: "devnet",
    anchor_tx_signature: tx,
    anchor_explorer_url: explorer,
  };
}

/**
 * Maps the latest subject overview + demo action to one or more Torque custom events (ordered).
 */
export function mapProofToTorqueEvent(input: {
  demoAction: DemoSandboxAction;
  overview: SubjectOverview;
  proofDigest: string | null;
  environmentLabel: string;
  userId: string;
}): MappedTorqueEmission[] {
  const { demoAction, overview } = input;
  const snap = overview.latest_proof_snapshot;
  const status = snap.status;
  const proofEligible = isProofStatusRewardEligible(status);
  const out: MappedTorqueEmission[] = [];

  if (demoAction === "clean_proof" && proofEligible) {
    out.push({
      event_name: "aproof.proof_verified",
      points_awarded: 25,
      eligible_for_rewards: true,
    });
  }
  if (demoAction === "failure" && (isNonConformantStatus(status) || overview.failure_count > 0)) {
    out.push({
      event_name: "aproof.failure_detected",
      points_awarded: 0,
      eligible_for_rewards: false,
    });
  }
  if (demoAction === "version_update" && proofEligible) {
    out.push({
      event_name: "aproof.runtime_upgrade_verified",
      points_awarded: 35,
      eligible_for_rewards: true,
    });
  }

  if (isSolanaDevnetAnchorConfirmed(overview)) {
    out.push({
      event_name: "aproof.anchor_verified",
      points_awarded: proofEligible ? 25 : 0,
      eligible_for_rewards: proofEligible,
    });
  }

  const seven = deriveSevenAngleStatus(overview.angles_summary);
  if (seven === "complete" && Boolean(snap.proof_id)) {
    out.push({
      event_name: "aproof.seven_angle_contract_completed",
      points_awarded: proofEligible ? 20 : 0,
      eligible_for_rewards: proofEligible,
    });
  }

  return out;
}

export type EmitResult = {
  ok: boolean;
  torque_sync_status: TorqueSyncStatus;
  torque_event_id: string | null;
  error_message: string | null;
  remote_body?: unknown;
  http_status: number | null;
  /** True only for HTTP 2xx whose final URL host matches the configured API base host. */
  verified_live: boolean;
  request_started_at: string | null;
  response_completed_at: string | null;
  duration_ms: number | null;
  response_body_preview: string | null;
  request_id: string | null;
  /** Set when a TCP outbound attempt was made (fetch entered). */
  outbound_http_executed: boolean;
};

function wrapHttpBody(cfg: TorqueRuntimeConfig, payload: TorqueCustomEventPayload): Record<string, unknown> {
  return {
    campaign_id: cfg.campaignId,
    event_name: payload.event_name,
    user_id: payload.user_id,
    wallet: payload.wallet,
    properties: payload,
  };
}

/**
 * Torque custom-event slugs: lowercase alphanumeric + underscores only (dots → underscores).
 * Internal AProof emissions keep dotted names; ingest.torque.so/events uses this shape.
 */
export function torqueIngestEventName(internalEventName: string): string {
  return internalEventName.replace(/\./g, "_");
}

/**
 * Torque HTTP ingester contract (see `@torque-labs/mcp` — POST {ingester}/events, header `x-api-key`).
 * `data` must match the registered Torque schema only (six fields).
 */
function buildTorqueIngestEventBody(payload: TorqueCustomEventPayload): Record<string, unknown> {
  const wallet = (payload.wallet || "").trim();
  const userId = (payload.user_id || "").trim();
  const userPubkey = wallet.length > 0 ? wallet : userId;
  return {
    userPubkey,
    timestamp: payload.timestamp,
    eventName: torqueIngestEventName(payload.event_name),
    data: {
      user_id: payload.user_id,
      subject_type: payload.subject_type,
      scenario_type: payload.scenario_type,
      proof_status: payload.proof_status,
      anchor_status: payload.anchor_status,
      points_awarded: payload.points_awarded,
    },
  };
}

async function postTorqueLive(
  cfg: TorqueRuntimeConfig,
  payload: TorqueCustomEventPayload,
  env: NodeJS.ProcessEnv,
): Promise<EmitResult> {
  const baseFailure = (
    status: TorqueSyncStatus,
    message: string | null,
    http: number | null,
    extras: Partial<EmitResult> = {},
  ): EmitResult => ({
    ok: false,
    torque_sync_status: status,
    torque_event_id: null,
    error_message: message,
    http_status: http,
    verified_live: false,
    request_started_at: extras.request_started_at ?? null,
    response_completed_at: extras.response_completed_at ?? null,
    duration_ms: extras.duration_ms ?? null,
    response_body_preview: extras.response_body_preview ?? null,
    request_id: extras.request_id ?? null,
    outbound_http_executed: extras.outbound_http_executed ?? false,
  });

  mergeTorqueLiveDiagnostics({
    resolved_custom_event_path: cfg.customEventPath,
    torque_environment: "live",
  });

  if (!liveTorqueCredentialsConfigured(cfg, env)) {
    mergeTorqueLiveDiagnostics({
      last_failure_message: TORQUE_LIVE_CREDENTIALS_ERROR,
    });
    return baseFailure("credentials_missing", TORQUE_LIVE_CREDENTIALS_ERROR, null);
  }

  if (!cfg.apiBaseUrl) {
    mergeTorqueLiveDiagnostics({ last_failure_message: TORQUE_LIVE_CREDENTIALS_ERROR });
    return baseFailure("credentials_missing", TORQUE_LIVE_CREDENTIALS_ERROR, null);
  }

  const hostCheck = validateLiveTorqueApiBaseUrl(cfg.apiBaseUrl);
  if (!hostCheck.ok) {
    mergeTorqueLiveDiagnostics({
      invalid_host_configuration: true,
      resolved_api_host: "",
      last_failure_message: hostCheck.message,
      last_outbound_url_display: null,
    });
    logTorqueLiveDiagnostic({
      phase: "blocked_invalid_host",
      environment: "live",
      message: hostCheck.message,
    });
    return baseFailure("failed", hostCheck.message, null);
  }

  const expectedHost = hostCheck.hostname.toLowerCase();
  const outboundUrl = joinUrl(cfg.apiBaseUrl, cfg.customEventPath);
  mergeTorqueLiveDiagnostics({
    resolved_api_host: hostCheck.hostname,
    last_outbound_url_display: outboundUrl,
    invalid_host_configuration: false,
  });

  const bodyJson = (() => {
    if (isTorqueIngestApiBaseUrl(cfg.apiBaseUrl)) {
      return JSON.stringify(buildTorqueIngestEventBody(payload));
    }
    return JSON.stringify(wrapHttpBody(cfg, payload));
  })();

  const headers: Record<string, string> = {
    "Content-Type": "application/json",
    Accept: "application/json",
  };
  if (cfg.apiKey) {
    if (isTorqueIngestApiBaseUrl(cfg.apiBaseUrl)) {
      headers["x-api-key"] = cfg.apiKey;
    } else {
      headers.Authorization = `Bearer ${cfg.apiKey}`;
    }
  }

  const requestStartedAt = new Date().toISOString();
  const t0 = Date.now();
  logTorqueLiveDiagnostic({
    phase: "outbound_http_start",
    environment: "live",
    host: hostCheck.hostname,
    path: cfg.customEventPath,
    method: "POST",
    request_timestamp: requestStartedAt,
  });

  try {
    const res = await fetch(outboundUrl, { method: "POST", headers, body: bodyJson });
    const text = await res.text();
    const responseCompletedAt = new Date().toISOString();
    const durationMs = Date.now() - t0;
    let responseHost: string;
    try {
      responseHost = new URL(res.url).hostname.toLowerCase();
    } catch {
      responseHost = "";
    }
    const httpInRange = res.status >= 200 && res.status < 300;
    const hostMatches = responseHost === expectedHost;
    const verifiedLive = httpInRange && hostMatches;

    let parsed: unknown;
    try {
      parsed = text ? JSON.parse(text) : null;
    } catch {
      parsed = { raw: text };
    }

    const preview = previewResponseText(text);
    const reqId =
      res.headers.get("x-request-id") ??
      res.headers.get("x-amzn-requestid") ??
      res.headers.get("cf-ray") ??
      null;

    const torqueId =
      verifiedLive && typeof parsed === "object" && parsed && parsed !== null
        ? String(
            (parsed as Record<string, unknown>).id ??
              (parsed as Record<string, unknown>).event_id ??
              (parsed as Record<string, unknown>).eventId ??
              "",
          ).trim() || null
        : null;

    mergeTorqueLiveDiagnostics({
      last_request_timestamp: requestStartedAt,
      last_response_timestamp: responseCompletedAt,
      last_response_duration_ms: durationMs,
      last_http_status: res.status,
      last_response_body_preview: preview,
      last_request_id: reqId,
      last_torque_event_id: torqueId,
      ...(verifiedLive
        ? {
            last_successful_verified_sync: responseCompletedAt,
            last_failure_message: null,
          }
        : {
            last_failure_message: httpInRange
              ? `Response host mismatch or unverified: response_host=${responseHost} expected=${expectedHost}`
              : typeof parsed === "object" && parsed && "message" in parsed
                ? String((parsed as { message: unknown }).message)
                : `HTTP ${res.status}`,
          }),
    });

    logTorqueLiveDiagnostic({
      phase: "outbound_http_done",
      environment: "live",
      http_status: res.status,
      duration_ms: durationMs,
      response_host: responseHost,
      expected_host: expectedHost,
      verified_live: verifiedLive,
      torque_event_id: torqueId,
      request_id: reqId,
    });

    if (!httpInRange) {
      const msg =
        typeof parsed === "object" && parsed && "message" in parsed
          ? String((parsed as { message: unknown }).message)
          : `HTTP ${res.status}`;
      return {
        ok: false,
        torque_sync_status: "failed",
        torque_event_id: null,
        error_message: msg,
        remote_body: parsed,
        http_status: res.status,
        verified_live: false,
        request_started_at: requestStartedAt,
        response_completed_at: responseCompletedAt,
        duration_ms: durationMs,
        response_body_preview: preview,
        request_id: reqId,
        outbound_http_executed: true,
      };
    }

    if (!hostMatches) {
      const msg = `Live Torque Sync Failed: response did not come from configured API host (got ${responseHost}, expected ${expectedHost}).`;
      return {
        ok: false,
        torque_sync_status: "failed",
        torque_event_id: null,
        error_message: msg,
        remote_body: parsed,
        http_status: res.status,
        verified_live: false,
        request_started_at: requestStartedAt,
        response_completed_at: responseCompletedAt,
        duration_ms: durationMs,
        response_body_preview: preview,
        request_id: reqId,
        outbound_http_executed: true,
      };
    }

    return {
      ok: true,
      torque_sync_status: "success",
      torque_event_id: torqueId,
      error_message: null,
      remote_body: parsed,
      http_status: res.status,
      verified_live: true,
      request_started_at: requestStartedAt,
      response_completed_at: responseCompletedAt,
      duration_ms: durationMs,
      response_body_preview: preview,
      request_id: reqId,
      outbound_http_executed: true,
    };
  } catch (e) {
    const responseCompletedAt = new Date().toISOString();
    const durationMs = Date.now() - t0;
    const msg = e instanceof Error ? e.message : String(e);
    mergeTorqueLiveDiagnostics({
      last_request_timestamp: requestStartedAt,
      last_response_timestamp: responseCompletedAt,
      last_response_duration_ms: durationMs,
      last_http_status: null,
      last_response_body_preview: null,
      last_torque_event_id: null,
      last_request_id: null,
      last_failure_message: msg,
    });
    logTorqueLiveDiagnostic({
      phase: "outbound_http_error",
      environment: "live",
      error: msg,
      duration_ms: durationMs,
    });
    return {
      ok: false,
      torque_sync_status: "failed",
      torque_event_id: null,
      error_message: msg,
      http_status: null,
      verified_live: false,
      request_started_at: requestStartedAt,
      response_completed_at: responseCompletedAt,
      duration_ms: durationMs,
      response_body_preview: null,
      request_id: null,
      outbound_http_executed: true,
    };
  }
}

function failFromViolation(message: string): EmitResult {
  return {
    ok: false,
    torque_sync_status: "failed",
    torque_event_id: null,
    error_message: message,
    http_status: null,
    verified_live: false,
    request_started_at: null,
    response_completed_at: null,
    duration_ms: null,
    response_body_preview: null,
    request_id: null,
    outbound_http_executed: false,
  };
}

/**
 * Sends a single custom event to live Torque (HTTP). No sandbox or local mirror.
 */
export async function emitTorqueCustomEvent(
  payload: TorqueCustomEventPayload,
  cfg: TorqueRuntimeConfig = getTorqueRuntimeConfig(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<EmitResult> {
  pushTorquePayloadSnapshot(payload as unknown as Record<string, unknown>);

  const viol = getTorqueConfigViolation(env);
  const violMsg = formatTorqueConfigViolationMessage(viol);
  if (violMsg) {
    return failFromViolation(violMsg);
  }

  return postTorqueLive(cfg, payload, env);
}

export type SyncTorqueRewardStateInput = {
  userId: string;
  demoAction: DemoSandboxAction;
  environmentId: string;
  subjectId: string;
  overview: SubjectOverview;
  proofDigest: string | null;
  environmentLabel: string;
};

/**
 * After a demo scenario completes: map emissions, emit each, update local reward + event log.
 */
export async function syncTorqueRewardState(
  input: SyncTorqueRewardStateInput,
  cfg: TorqueRuntimeConfig = getTorqueRuntimeConfig(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<void> {
  const viol = getTorqueConfigViolation(env);
  if (viol) {
    return;
  }

  const uid = normalizeTorqueUserId(input.userId);

  const emissions = mapProofToTorqueEvent({
    demoAction: input.demoAction,
    overview: input.overview,
    proofDigest: input.proofDigest,
    environmentLabel: input.environmentLabel,
    userId: uid,
  });

  const integrity = trackDemoScenarioCompletion(uid, input.environmentId, input.subjectId, input.demoAction);

  if (integrity.shouldGrantIntegrityBonus) {
    emissions.push({
      event_name: "aproof.integrity_campaign_completed",
      points_awarded: 100,
      eligible_for_rewards: true,
    });
  }

  const meta = anchorPayloadFields(input.overview);
  const wallet =
    input.overview.status_strip.latest_anchor_metadata.wallet_public_key?.trim() || uid;
  const subjectType = input.overview.subject_header.subject_type;
  const seven = deriveSevenAngleStatus(input.overview.angles_summary);
  const now = new Date().toISOString();

  for (const em of emissions) {
    const gated = applyIntegrityRewardGate(input.overview.latest_proof_snapshot.status, em);
    const payload: TorqueCustomEventPayload = {
      event_name: em.event_name,
      user_id: uid,
      wallet,
      subject_id: input.subjectId,
      subject_type: subjectType,
      proof_id: input.overview.latest_proof_snapshot.proof_id,
      proof_digest: input.proofDigest,
      scenario_type: input.demoAction,
      proof_status: input.overview.latest_proof_snapshot.status,
      anchor_status: meta.anchor_status,
      solana_cluster: meta.solana_cluster,
      anchor_tx_signature: meta.anchor_tx_signature,
      anchor_explorer_url: meta.anchor_explorer_url,
      seven_angle_status: seven,
      points_awarded: gated.points_awarded,
      eligible_for_rewards: gated.eligible_for_rewards,
      timestamp: now,
      environment: input.environmentLabel,
      torque_environment: "live",
      source: "aproof",
    };

    const result = await emitTorqueCustomEvent(payload, cfg, env);
    const at = new Date().toISOString();
    const syncSuccess = result.ok && result.verified_live && result.torque_sync_status === "success";
    if (syncSuccess) {
      recordTorqueSyncMeta(true, null, at);
    } else if (result.torque_sync_status === "failed" || result.torque_sync_status === "credentials_missing") {
      recordTorqueSyncMeta(false, result.error_message, at);
    }

    const pointsForRow = syncSuccess ? gated.points_awarded : 0;
    const ledgerEligible = syncSuccess && gated.eligible_for_rewards;

    const row: TorqueEventRow = {
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`,
      torque_event_name: isTorqueIngestApiBaseUrl(cfg.apiBaseUrl)
        ? torqueIngestEventName(em.event_name)
        : em.event_name,
      proof_id: payload.proof_id,
      subject_id: input.subjectId,
      subject_type: subjectType,
      scenario_type: input.demoAction,
      proof_status: payload.proof_status,
      points_awarded: pointsForRow,
      eligible_for_rewards: gated.eligible_for_rewards,
      incentive_triggered: ledgerEligible && pointsForRow > 0,
      torque_sync_status: syncSuccess ? "success" : result.torque_sync_status,
      torque_event_id: result.torque_event_id,
      timestamp: at,
      proof_digest: input.proofDigest,
      anchor_status: payload.anchor_status,
      seven_angle_status: seven,
      error_message: result.error_message,
      payload: payload as unknown as Record<string, unknown>,
      torque_http_status: result.http_status,
      anchor_tx_signature: meta.anchor_tx_signature || null,
      anchor_explorer_url: meta.anchor_explorer_url || null,
      torque_remote_body: result.remote_body ?? null,
      verified_live_torque: result.verified_live,
      response_duration_ms: result.duration_ms,
      response_body_preview: result.response_body_preview,
      request_id: result.request_id,
    };
    appendTorqueEvent(row);

    recordTorqueRoundtripLast({
      scenario_type: input.demoAction,
      proof_generated: Boolean(input.overview.latest_proof_snapshot.proof_id),
      solana_anchor_confirmed: isSolanaDevnetAnchorConfirmed(input.overview),
      outbound_http_attempted: result.outbound_http_executed,
      response_received: result.response_completed_at !== null,
      points_awarded_after_verified_success: ledgerEligible && pointsForRow > 0,
      at,
    });

    if (syncSuccess) {
      if (em.event_name === "aproof.failure_detected") {
        applyPointsToUser(uid, { failure: 1 });
      }
      if (ledgerEligible && pointsForRow > 0) {
        const delta: Parameters<typeof applyPointsToUser>[1] = {};
        if (em.event_name === "aproof.integrity_campaign_completed") {
          delta.integrity = 100;
        } else {
          delta.points = pointsForRow;
        }
        if (em.event_name === "aproof.proof_verified") {
          delta.clean = 1;
          delta.streakDelta = 1;
        }
        if (em.event_name === "aproof.runtime_upgrade_verified") delta.upgrade = 1;
        if (em.event_name === "aproof.anchor_verified") delta.anchor = 1;
        if (em.event_name === "aproof.seven_angle_contract_completed") delta.sevenAngle = 1;
        applyPointsToUser(uid, delta);
      }
    }
    if (
      em.event_name === "aproof.integrity_campaign_completed" &&
      syncSuccess &&
      integrity.shouldGrantIntegrityBonus &&
      ledgerEligible &&
      pointsForRow > 0
    ) {
      markIntegrityBonusGranted(uid, input.environmentId, input.subjectId);
    }
  }
}

function pickLiveSyncUiLabel(
  events: TorqueEventRow[],
  credsOk: boolean,
  violationMsg: string | null,
  invalidHostFromConfig: boolean,
): string {
  if (violationMsg) return "Live Torque configuration invalid";
  if (invalidHostFromConfig) return TORQUE_INVALID_HOST_MESSAGE;
  if (!credsOk) return "Live Torque Credentials Missing";

  const lastVerified = events.find((e) => e.verified_live_torque && e.torque_sync_status === "success");
  const lastBad = events.find(
    (e) => e.torque_sync_status === "failed" || e.torque_sync_status === "credentials_missing",
  );
  if (
    lastBad &&
    (!lastVerified || new Date(lastBad.timestamp).getTime() > new Date(lastVerified.timestamp).getTime())
  ) {
    return lastBad.torque_sync_status === "credentials_missing"
      ? "Live Torque Credentials Missing"
      : "Live Torque Sync Failed";
  }
  if (lastVerified) return "Live Torque Sync";
  return "Awaiting verified Live Torque sync";
}

export function getTorqueLiveDiagnosticsForApi(
  cfg: TorqueRuntimeConfig = getTorqueRuntimeConfig(),
  _env: NodeJS.ProcessEnv = process.env,
): TorqueLiveDiagnostics {
  const snap = getTorqueLiveDiagnosticsSnapshot();
  if (!cfg.apiBaseUrl) {
    return {
      ...snap,
      resolved_api_host: snap.resolved_api_host || "—",
      resolved_custom_event_path: cfg.customEventPath,
      torque_environment: "live",
    };
  }
  const hostVal = validateLiveTorqueApiBaseUrl(cfg.apiBaseUrl);
  const invalidFromConfig = !hostVal.ok;
  return {
    ...snap,
    resolved_api_host: hostVal.ok ? hostVal.hostname : "—",
    resolved_custom_event_path: cfg.customEventPath,
    invalid_host_configuration: snap.invalid_host_configuration || invalidFromConfig,
    torque_environment: "live",
    last_failure_message:
      invalidFromConfig && !snap.last_request_timestamp && !hostVal.ok
        ? hostVal.message
        : snap.last_failure_message,
  };
}

export function getTorqueCampaignSummary(
  cfg: TorqueRuntimeConfig = getTorqueRuntimeConfig(),
  env: NodeJS.ProcessEnv = process.env,
): TorqueCampaignSummary {
  const events = getTorqueEventsSnapshot();
  const rewarded = events.filter((e) => e.verified_live_torque && e.points_awarded > 0).length;
  const points = listUserRewardsForLeaderboard().reduce((a, u) => a + u.total_points, 0);
  const violationMsg = formatTorqueConfigViolationMessage(getTorqueConfigViolation(env));
  const credsOk = !violationMsg && liveTorqueCredentialsConfigured(cfg, env);
  const cfgHostCheck = cfg.apiBaseUrl ? validateLiveTorqueApiBaseUrl(cfg.apiBaseUrl) : { ok: true as const };
  const invalidHostFromConfig = Boolean(cfg.apiBaseUrl) && credsOk && !cfgHostCheck.ok;
  const uiLabel = pickLiveSyncUiLabel(events, credsOk, violationMsg, invalidHostFromConfig);

  const lastOk = events.find((e) => e.verified_live_torque && e.torque_sync_status === "success");
  const lastBad = events.find(
    (e) => e.torque_sync_status === "failed" || e.torque_sync_status === "credentials_missing",
  );

  let lastError = violationMsg ?? lastBad?.error_message ?? null;
  if (!credsOk && !violationMsg && !lastError) lastError = TORQUE_LIVE_CREDENTIALS_ERROR;
  if (invalidHostFromConfig && !lastBad) {
    lastError = !cfgHostCheck.ok ? cfgHostCheck.message : TORQUE_INVALID_HOST_MESSAGE;
  }

  const diag = getTorqueLiveDiagnosticsSnapshot();
  const verifiedHealthy =
    lastOk &&
    (!lastBad || new Date(lastOk.timestamp).getTime() >= new Date(lastBad.timestamp).getTime());

  return {
    campaign_name: CAMPAIGN_NAME,
    campaign_description: CAMPAIGN_DESCRIPTION,
    torque_mode: "live",
    torque_sync_status:
      invalidHostFromConfig || (lastBad && !verifiedHealthy)
        ? "degraded"
        : events.some((e) => e.verified_live_torque && e.torque_sync_status === "success")
          ? "healthy"
          : "idle",
    campaign_id: cfg.campaignId,
    total_custom_events_sent: events.length,
    total_rewarded_proofs: rewarded,
    total_points_or_incentives: points,
    last_successful_sync: lastOk?.timestamp ?? diag.last_successful_verified_sync ?? null,
    last_failed_sync: lastBad?.timestamp ?? null,
    last_error_message: lastError,
    leaderboard_source: getLeaderboardFromRemote() ? "torque_api" : "from_successful_live_syncs",
    ui_label: uiLabel,
  };
}

export type TorqueLeaderboardRow = {
  rank: number;
  user_id: string;
  total_points: number;
  label: string;
};

export async function getTorqueLeaderboard(
  cfg: TorqueRuntimeConfig = getTorqueRuntimeConfig(),
): Promise<{ rows: TorqueLeaderboardRow[]; source_note: string }> {
  setLeaderboardFromRemote(false);
  const restBase = cfg.restApiBaseUrl ?? cfg.apiBaseUrl;
  if (restBase && cfg.apiKey && cfg.campaignId) {
    try {
      const url = joinUrl(restBase, `/v1/campaigns/${encodeURIComponent(cfg.campaignId)}/leaderboard`);
      const res = await fetch(url, {
        headers: { Authorization: `Bearer ${cfg.apiKey}`, Accept: "application/json" },
      });
      if (res.ok) {
        const data = (await res.json()) as unknown;
        if (Array.isArray(data)) {
          setLeaderboardFromRemote(true);
          return {
            rows: (data as Record<string, unknown>[]).map((r, i) => ({
              rank: i + 1,
              user_id: String(r.user_id ?? r.userId ?? r.wallet ?? ""),
              total_points: Number(r.points ?? r.total_points ?? 0),
              label: String(r.label ?? ""),
            })),
            source_note: "Torque API",
          };
        }
        if (typeof data === "object" && data && "items" in data && Array.isArray((data as { items: unknown }).items)) {
          const items = (data as { items: Record<string, unknown>[] }).items;
          setLeaderboardFromRemote(true);
          return {
            rows: items.map((r, i) => ({
              rank: i + 1,
              user_id: String(r.user_id ?? r.userId ?? r.wallet ?? ""),
              total_points: Number(r.points ?? r.total_points ?? 0),
              label: String(r.label ?? ""),
            })),
            source_note: "Torque API",
          };
        }
      }
    } catch {
      /* fall through */
    }
  }

  const local = listUserRewardsForLeaderboard();
  return {
    rows: local.map((u, i) => ({
      rank: i + 1,
      user_id: u.user_id,
      total_points: u.total_points,
      label: "",
    })),
    source_note: "Conformant-only points from successful Live Torque syncs (this session)",
  };
}

export function getRecentTorqueEvents(): TorqueEventRow[] {
  return getTorqueEventsSnapshot();
}

export function getLatestTorquePayloads(): Record<string, unknown>[] {
  return getLatestPayloadsSnapshot();
}

export function getTorqueFrictionLog(): TorqueFrictionEntry[] {
  return getFrictionLog();
}

export function updateTorqueFrictionLog(entries: TorqueFrictionEntry[]): void {
  replaceFrictionLog(entries);
}

export async function sendTorqueTestPing(
  userId: string,
  cfg: TorqueRuntimeConfig = getTorqueRuntimeConfig(),
  env: NodeJS.ProcessEnv = process.env,
): Promise<EmitResult> {
  const payload: TorqueCustomEventPayload = {
    event_name: "aproof.integration_test",
    user_id: userId,
    wallet: userId,
    subject_id: "00000000-0000-4000-8000-000000000000",
    subject_type: "system",
    proof_id: null,
    proof_digest: null,
    scenario_type: "clean_proof",
    proof_status: "verified",
    anchor_status: "pending",
    solana_cluster: "devnet",
    anchor_tx_signature: "",
    anchor_explorer_url: "",
    seven_angle_status: "unknown",
    points_awarded: 0,
    eligible_for_rewards: false,
    timestamp: new Date().toISOString(),
    environment: "testnet",
    torque_environment: "live",
    source: "aproof",
  };
  return emitTorqueCustomEvent(payload, cfg, env);
}

export { countSuccessfulSyncs, getOrCreateUserRewards, type TorqueUserRewardState };
