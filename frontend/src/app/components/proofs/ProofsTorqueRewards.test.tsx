import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";
import type { TorqueCampaignResponse } from "../../../api/types";
import { ProofsTorqueRewards } from "./ProofsTorqueRewards";

const mockLiveDiagnostics = {
  torque_environment: "live" as const,
  resolved_api_host: "torque.test",
  resolved_custom_event_path: "/events",
  last_outbound_url_display: null as string | null,
  last_request_timestamp: null as string | null,
  last_response_timestamp: null as string | null,
  last_response_duration_ms: null as number | null,
  last_http_status: null as number | null,
  last_response_body_preview: null as string | null,
  last_torque_event_id: null as string | null,
  last_request_id: null as string | null,
  last_failure_message: null as string | null,
  last_successful_verified_sync: null as string | null,
  invalid_host_configuration: false,
  roundtrip_last: null,
};

const campaignNested = {
  campaign_name: "AProof Integrity Campaign",
  campaign_description: "d",
  torque_mode: "live" as const,
  ui_label: "Live Torque Sync",
  sync_status: "idle" as const,
  campaign_id: null,
  total_custom_events_sent: 0,
  total_rewarded_proofs: 0,
  total_points_or_incentives: 0,
  last_successful_sync: null,
  last_failed_sync: null,
  last_error_message: null,
  leaderboard_source: "from_successful_live_syncs" as const,
};

const mockCampaignData: TorqueCampaignResponse = {
  ...campaignNested,
  campaign: campaignNested,
  user_stats: {
    user_id: "session-user-1",
    wallet: "session-user-1",
    total_points: 0,
    proof_streak: 0,
    clean_proofs_completed: 0,
    failures_detected: 0,
    runtime_upgrades_verified: 0,
    anchor_verified_count: 0,
    seven_angle_completed_count: 0,
    integrity_campaign_completed: false,
  },
  friction_log: [],
  live_diagnostics: mockLiveDiagnostics,
};

const torqueHooks = vi.hoisted(() => ({
  useTorqueLatestPayloads: vi.fn(() => ({ isLoading: false, data: [] as Record<string, unknown>[] })),
}));

vi.mock("../../../hooks/useTorqueDashboard", () => ({
  torqueQueryKeys: { all: ["torque"] },
  useTorqueCampaign: () => ({ isLoading: false, isError: false, data: mockCampaignData }),
  useTorqueLeaderboard: () => ({ isLoading: false, isError: false, data: { rows: [], source_note: "" } }),
  useTorqueRecentEvents: () => ({ isLoading: false, data: [] }),
  useTorqueLatestPayloads: torqueHooks.useTorqueLatestPayloads,
  useTorqueTestPing: () => ({ isPending: false, mutateAsync: vi.fn() }),
  useTorqueFrictionSave: () => ({ isPending: false, mutate: vi.fn() }),
}));

describe("ProofsTorqueRewards", () => {
  it("renders user_stats without reading undefined user_id", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ProofsTorqueRewards />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("heading", { name: /Torque Rewards/i })).toBeInTheDocument();
    expect(screen.getAllByText("session-user-1").length).toBeGreaterThanOrEqual(1);
  });

  it("does not surface deprecated Torque sandbox / local mirror copy", () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <ProofsTorqueRewards />
      </QueryClientProvider>,
    );
    const lower = container.textContent?.toLowerCase() ?? "";
    expect(lower.includes("sandbox / local torque mirror")).toBe(false);
    expect(lower.includes("local torque mirror")).toBe(false);
    expect(lower.includes("torque sandbox")).toBe(false);
    expect(lower.includes("devnet torque sync")).toBe(false);
  });

  it("payload viewer shows eligible_for_rewards=false for failure snapshot rows", () => {
    torqueHooks.useTorqueLatestPayloads.mockReturnValueOnce({
      isLoading: false,
      data: [
        {
          event_name: "aproof.failure_detected",
          points_awarded: 0,
          eligible_for_rewards: false,
          proof_status: "violated",
        },
      ],
    });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const { container } = render(
      <QueryClientProvider client={qc}>
        <ProofsTorqueRewards />
      </QueryClientProvider>,
    );
    expect(container.textContent).toContain('"eligible_for_rewards": false');
    expect(container.textContent).toContain('"points_awarded": 0');
  });
});
