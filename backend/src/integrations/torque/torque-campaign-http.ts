/**
 * Stable GET /torque/campaign JSON contract (AProof × Torque).
 */
import { getTorqueCampaignSummary, getTorqueLiveDiagnosticsForApi } from "./TorqueAdapter.js";
import { getFrictionLog, getOrCreateUserRewards, type TorqueLiveDiagnostics } from "./torque-state.js";
import { normalizeTorqueUserId } from "./torque-user-id.js";

export { normalizeTorqueUserId } from "./torque-user-id.js";

export type TorqueCampaignGetResponse = {
  campaign: {
    campaign_name: string;
    campaign_description: string;
    torque_mode: "live";
    ui_label: string;
    sync_status: "idle" | "syncing" | "healthy" | "degraded";
    campaign_id: string | null;
    total_custom_events_sent: number;
    total_rewarded_proofs: number;
    total_points_or_incentives: number;
    last_successful_sync: string | null;
    last_failed_sync: string | null;
    last_error_message: string | null;
    leaderboard_source: "torque_api" | "from_successful_live_syncs";
  };
  campaign_name: string;
  torque_mode: "live";
  ui_label: string;
  sync_status: "idle" | "syncing" | "healthy" | "degraded";
  campaign_id: string | null;
  total_custom_events_sent: number;
  total_rewarded_proofs: number;
  total_points_or_incentives: number;
  last_successful_sync: string | null;
  last_failed_sync: string | null;
  last_error_message: string | null;
  leaderboard_source: "torque_api" | "from_successful_live_syncs";
  user_stats: {
    user_id: string;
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
  friction_log: ReturnType<typeof getFrictionLog>;
  live_diagnostics: TorqueLiveDiagnostics;
};

export function buildTorqueCampaignGetResponse(sessionUserId: string | undefined | null): TorqueCampaignGetResponse {
  const uid = normalizeTorqueUserId(sessionUserId);
  const summary = getTorqueCampaignSummary();
  const rewards = getOrCreateUserRewards(uid);
  const wallet = rewards.wallet?.trim() || uid;

  const user_stats: TorqueCampaignGetResponse["user_stats"] = {
    user_id: uid,
    wallet,
    total_points: rewards.total_points,
    proof_streak: rewards.proof_streak,
    clean_proofs_completed: rewards.clean_proofs_completed,
    failures_detected: rewards.failures_detected,
    runtime_upgrades_verified: rewards.runtime_upgrades_verified,
    anchor_verified_count: rewards.anchor_verified_count,
    seven_angle_completed_count: rewards.seven_angle_completed_count,
    integrity_campaign_completed: rewards.integrity_campaign_completed,
  };

  const campaign: TorqueCampaignGetResponse["campaign"] = {
    campaign_name: summary.campaign_name,
    campaign_description: summary.campaign_description,
    torque_mode: summary.torque_mode,
    ui_label: summary.ui_label,
    sync_status: summary.torque_sync_status,
    campaign_id: summary.campaign_id,
    total_custom_events_sent: summary.total_custom_events_sent,
    total_rewarded_proofs: summary.total_rewarded_proofs,
    total_points_or_incentives: summary.total_points_or_incentives,
    last_successful_sync: summary.last_successful_sync,
    last_failed_sync: summary.last_failed_sync,
    last_error_message: summary.last_error_message,
    leaderboard_source: summary.leaderboard_source,
  };

  return {
    campaign,
    campaign_name: summary.campaign_name,
    torque_mode: summary.torque_mode,
    ui_label: summary.ui_label,
    sync_status: summary.torque_sync_status,
    campaign_id: summary.campaign_id,
    total_custom_events_sent: summary.total_custom_events_sent,
    total_rewarded_proofs: summary.total_rewarded_proofs,
    total_points_or_incentives: summary.total_points_or_incentives,
    last_successful_sync: summary.last_successful_sync,
    last_failed_sync: summary.last_failed_sync,
    last_error_message: summary.last_error_message,
    leaderboard_source: summary.leaderboard_source,
    user_stats,
    friction_log: getFrictionLog(),
    live_diagnostics: getTorqueLiveDiagnosticsForApi(),
  };
}
