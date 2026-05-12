import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { apiFetch } from "../api/client";
import type {
  TorqueCampaignResponse,
  TorqueFrictionEntry,
  TorqueLeaderboardResponse,
  TorqueEventRow,
} from "../api/types";

export const torqueQueryKeys = {
  all: ["torque"] as const,
  campaign: () => [...torqueQueryKeys.all, "campaign"] as const,
  leaderboard: () => [...torqueQueryKeys.all, "leaderboard"] as const,
  events: () => [...torqueQueryKeys.all, "events"] as const,
  payloads: () => [...torqueQueryKeys.all, "payloads"] as const,
};

export function useTorqueCampaign(enabled = true) {
  return useQuery({
    queryKey: torqueQueryKeys.campaign(),
    queryFn: () => apiFetch<TorqueCampaignResponse>("/torque/campaign"),
    enabled,
  });
}

export function useTorqueLeaderboard(enabled = true) {
  return useQuery({
    queryKey: torqueQueryKeys.leaderboard(),
    queryFn: () => apiFetch<TorqueLeaderboardResponse>("/torque/leaderboard"),
    enabled,
  });
}

export function useTorqueRecentEvents(enabled = true) {
  return useQuery({
    queryKey: torqueQueryKeys.events(),
    queryFn: () => apiFetch<{ items: TorqueEventRow[] }>("/torque/events/recent"),
    enabled,
    select: (d) => d.items,
  });
}

export function useTorqueLatestPayloads(enabled = true) {
  return useQuery({
    queryKey: torqueQueryKeys.payloads(),
    queryFn: () => apiFetch<{ payloads: Record<string, unknown>[] }>("/torque/events/latest-payload"),
    enabled,
    select: (d) => d.payloads,
  });
}

export type TorqueTestEventResult = {
  ok: boolean;
  torque_sync_status?: string;
  error_message?: string | null;
  http_status?: number | null;
  torque_event_id?: string | null;
  verified_live?: boolean;
  duration_ms?: number | null;
  response_body_preview?: string | null;
  request_id?: string | null;
  request_started_at?: string | null;
  response_completed_at?: string | null;
};

export function useTorqueTestPing() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: () =>
      apiFetch<TorqueTestEventResult>("/torque/test-event", { method: "POST", body: "{}" }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: torqueQueryKeys.all });
    },
  });
}

export function useTorqueFrictionSave() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (entries: TorqueFrictionEntry[]) =>
      apiFetch<{ ok: boolean; entries: TorqueFrictionEntry[] }>("/torque/friction", {
        method: "POST",
        body: JSON.stringify({ entries }),
      }),
    onSuccess: async () => {
      await qc.invalidateQueries({ queryKey: torqueQueryKeys.all });
    },
  });
}
