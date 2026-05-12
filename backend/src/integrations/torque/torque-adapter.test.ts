import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SubjectOverview } from "../../dto/subject-overview.js";
import { PRODUCT_ANGLE_NAMES } from "../../dto/product-angles.js";
import {
  applyIntegrityRewardGate,
  deriveSevenAngleStatus,
  emitTorqueCustomEvent,
  getRecentTorqueEvents,
  isProofStatusRewardEligible,
  isSolanaDevnetAnchorConfirmed,
  mapProofToTorqueEvent,
  syncTorqueRewardState,
  torqueIngestEventName,
} from "./TorqueAdapter.js";
import { getLatestPayloadsSnapshot, listUserRewardsForLeaderboard, resetTorqueStateForTests } from "./torque-state.js";
import { getTorqueRuntimeConfig, TORQUE_INVALID_HOST_MESSAGE } from "./torque-env.js";
import {
  hasIntegrityBonusForSubject,
  markIntegrityBonusGranted,
  trackDemoScenarioCompletion,
} from "./torque-state.js";

const savedGlobalFetch = globalThis.fetch;

const DEFAULT_TORQUE_OUTBOUND_URL = "https://torque.test/api/v1/custom-events";

function liveTorqueTestResponse(
  body: unknown,
  status: number,
  opts?: { url?: string; requestId?: string },
): Response {
  const headers: Record<string, string> = {};
  if (opts?.requestId) headers["x-request-id"] = opts.requestId;
  const r = new Response(JSON.stringify(body), { status, headers });
  Object.defineProperty(r, "url", { value: opts?.url ?? DEFAULT_TORQUE_OUTBOUND_URL, configurable: true });
  return r;
}

function stubAllLiveTorqueEnv() {
  vi.stubEnv("TORQUE_ENABLED", "true");
  vi.stubEnv("TORQUE_API_KEY", "test-key");
  vi.stubEnv("TORQUE_CAMPAIGN_ID", "camp-1");
  vi.stubEnv("TORQUE_API_BASE_URL", "https://torque.test/api");
  vi.stubEnv("TORQUE_MCP_ENDPOINT", "https://torque.test/mcp");
  vi.stubEnv("TORQUE_CUSTOM_EVENT_HTTP_PATH", "/v1/custom-events");
}

function anglesAllPass(): SubjectOverview["angles_summary"] {
  return PRODUCT_ANGLE_NAMES.map((angle) => ({
    angle,
    status: "pass",
    reason_code: "OK",
  }));
}

function solanaConfirmedMeta(): SubjectOverview["status_strip"]["latest_anchor_metadata"] {
  return {
    anchor_id: "a1",
    batch_id: "b1",
    root_hash: "r1",
    proof_count: 1,
    proof_ids: [],
    network: "solana-devnet",
    cluster: "devnet",
    anchor_mode: "solana-devnet",
    tx_signature: "devnetSig123",
    explorer_url: "https://explorer.solana.com/tx/devnetSig123?cluster=devnet",
    wallet_public_key: "W111",
    status: "confirmed",
    confirmation_status: null,
    anchored_at: null,
    created_at: null,
    error_message: null,
  };
}

function baseOverview(over: Partial<SubjectOverview> = {}): SubjectOverview {
  return {
    subject_header: { subject_type: "model" } as SubjectOverview["subject_header"],
    metadata: {},
    event_count: 0,
    proof_event_count: 0,
    angle_result_count: 0,
    baseline_count: 0,
    active_angle_count: 0,
    failure_count: 0,
    anchor_status: "not_anchored",
    latest_proof: null,
    latest_proof_status: null,
    baselines_summary: [],
    status_strip: {
      total_events: 0,
      total_proofs: 0,
      active_failures: 0,
      lineage_count: 0,
      latest_anchor_batch_id: null,
      baseline_coverage: 0,
      latest_anchor_metadata: {} as SubjectOverview["status_strip"]["latest_anchor_metadata"],
    },
    latest_proof_snapshot: {
      proof_id: "proof-1",
      status: "conformant",
      flags: 0,
      delta_detected: false,
      anchor_status: "pending",
    },
    angles_summary: anglesAllPass(),
    recent_events: [],
    active_failures_list: [],
    pipeline_state: {
      raw_ingested: true,
      canonicalized: true,
      identity_resolved: true,
      baseline_resolved: true,
      angles_evaluated: true,
      proof_built: true,
      anchorable: true,
    },
    ...over,
  } as SubjectOverview;
}

function overviewConformantWithDevnetAnchor(): SubjectOverview {
  return baseOverview({
    status_strip: {
      ...baseOverview().status_strip,
      latest_anchor_metadata: solanaConfirmedMeta(),
    },
    angles_summary: anglesAllPass(),
  });
}

function overviewViolatedWithDevnetAnchor(): SubjectOverview {
  return baseOverview({
    latest_proof_snapshot: {
      proof_id: "pf",
      status: "violated",
      flags: 1,
      delta_detected: true,
      anchor_status: "confirmed",
    },
    failure_count: 1,
    status_strip: {
      ...baseOverview().status_strip,
      latest_anchor_metadata: solanaConfirmedMeta(),
    },
    angles_summary: anglesAllPass(),
  });
}

describe("TorqueAdapter mapping", () => {
  it("maps clean conformant proof to aproof.proof_verified", () => {
    const emissions = mapProofToTorqueEvent({
      demoAction: "clean_proof",
      overview: baseOverview(),
      proofDigest: "d1",
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).toContain("aproof.proof_verified");
    expect(emissions.find((e) => e.event_name === "aproof.proof_verified")?.points_awarded).toBe(25);
    expect(emissions.find((e) => e.event_name === "aproof.proof_verified")?.eligible_for_rewards).toBe(true);
  });

  it("does not map clean proof to proof_verified when overview aggregate is verified (not conformant)", () => {
    const emissions = mapProofToTorqueEvent({
      demoAction: "clean_proof",
      overview: baseOverview({
        latest_proof_snapshot: {
          proof_id: "p-v",
          status: "verified",
          flags: 0,
          delta_detected: false,
          anchor_status: "pending",
        },
      }),
      proofDigest: "d1",
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).not.toContain("aproof.proof_verified");
  });

  it("maps failure scenario with violations to aproof.failure_detected", () => {
    const emissions = mapProofToTorqueEvent({
      demoAction: "failure",
      overview: baseOverview({
        latest_proof_snapshot: {
          proof_id: "p2",
          status: "violated",
          flags: 1,
          delta_detected: true,
          anchor_status: "pending",
        },
        failure_count: 2,
      }),
      proofDigest: null,
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).toContain("aproof.failure_detected");
    const failEm = emissions.find((e) => e.event_name === "aproof.failure_detected");
    expect(failEm?.points_awarded).toBe(0);
    expect(failEm?.eligible_for_rewards).toBe(false);
  });

  it("maps runtime upgrade conformant proof to aproof.runtime_upgrade_verified", () => {
    const emissions = mapProofToTorqueEvent({
      demoAction: "version_update",
      overview: baseOverview(),
      proofDigest: "d3",
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).toContain("aproof.runtime_upgrade_verified");
    expect(emissions.find((e) => e.event_name === "aproof.runtime_upgrade_verified")?.points_awarded).toBe(35);
  });

  it("adds aproof.anchor_verified only for confirmed Solana devnet anchor with tx", () => {
    const ov = baseOverview({
      status_strip: {
        ...baseOverview().status_strip,
        latest_anchor_metadata: solanaConfirmedMeta(),
      },
    });
    expect(isSolanaDevnetAnchorConfirmed(ov)).toBe(true);
    const emissions = mapProofToTorqueEvent({
      demoAction: "clean_proof",
      overview: ov,
      proofDigest: "d4",
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).toContain("aproof.anchor_verified");
    const anchorEm = emissions.find((e) => e.event_name === "aproof.anchor_verified");
    expect(anchorEm?.points_awarded).toBe(25);
    expect(anchorEm?.eligible_for_rewards).toBe(true);
  });

  it("emits anchor_verified with zero points when proof is violated but Solana devnet anchor is confirmed", () => {
    const ov = baseOverview({
      latest_proof_snapshot: {
        proof_id: "pv",
        status: "violated",
        flags: 1,
        delta_detected: true,
        anchor_status: "confirmed",
      },
      failure_count: 1,
      status_strip: {
        ...baseOverview().status_strip,
        latest_anchor_metadata: solanaConfirmedMeta(),
      },
    });
    const emissions = mapProofToTorqueEvent({
      demoAction: "failure",
      overview: ov,
      proofDigest: "dx",
      environmentLabel: "testnet",
      userId: "u1",
    });
    const anchorEm = emissions.find((e) => e.event_name === "aproof.anchor_verified");
    expect(anchorEm).toBeDefined();
    expect(anchorEm?.points_awarded).toBe(0);
    expect(anchorEm?.eligible_for_rewards).toBe(false);
  });

  it("does not emit anchor_verified when proof snapshot says confirmed but metadata is not devnet+tx", () => {
    const emissions = mapProofToTorqueEvent({
      demoAction: "clean_proof",
      overview: baseOverview({
        latest_proof_snapshot: {
          proof_id: "p4",
          status: "conformant",
          flags: 0,
          delta_detected: false,
          anchor_status: "confirmed",
        },
        status_strip: {
          ...baseOverview().status_strip,
          latest_anchor_metadata: {
            ...solanaConfirmedMeta(),
            anchor_mode: "mock",
            tx_signature: null,
            explorer_url: null,
            status: "confirmed",
          } as SubjectOverview["status_strip"]["latest_anchor_metadata"],
        },
      }),
      proofDigest: "d4",
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).not.toContain("aproof.anchor_verified");
  });

  it("adds aproof.seven_angle_contract_completed when all angles pass and proof exists", () => {
    expect(deriveSevenAngleStatus(anglesAllPass())).toBe("complete");
    const emissions = mapProofToTorqueEvent({
      demoAction: "clean_proof",
      overview: baseOverview({ angles_summary: anglesAllPass() }),
      proofDigest: "d5",
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).toContain("aproof.seven_angle_contract_completed");
  });

  it("does not emit seven_angle when proof_id is missing", () => {
    const emissions = mapProofToTorqueEvent({
      demoAction: "clean_proof",
      overview: baseOverview({
        latest_proof_snapshot: {
          proof_id: null,
          status: "conformant",
          flags: 0,
          delta_detected: false,
          anchor_status: "pending",
        },
        angles_summary: anglesAllPass(),
      }),
      proofDigest: null,
      environmentLabel: "testnet",
      userId: "u1",
    });
    expect(emissions.map((e) => e.event_name)).not.toContain("aproof.seven_angle_contract_completed");
  });

  it("awards integrity_campaign_completed only once per user/env/subject cycle", () => {
    resetTorqueStateForTests();
    const u = "user-a";
    const e = "env-a";
    const s = "sub-a";
    expect(trackDemoScenarioCompletion(u, e, s, "clean_proof").shouldGrantIntegrityBonus).toBe(false);
    expect(trackDemoScenarioCompletion(u, e, s, "failure").shouldGrantIntegrityBonus).toBe(false);
    expect(trackDemoScenarioCompletion(u, e, s, "version_update").shouldGrantIntegrityBonus).toBe(true);
    markIntegrityBonusGranted(u, e, s);
    expect(hasIntegrityBonusForSubject(u, e, s)).toBe(true);
    expect(trackDemoScenarioCompletion(u, e, s, "clean_proof").shouldGrantIntegrityBonus).toBe(false);
  });
});

describe("Integrity reward gate", () => {
  it("only conformant overview aggregate is reward-eligible", () => {
    expect(isProofStatusRewardEligible("conformant")).toBe(true);
    expect(isProofStatusRewardEligible("verified")).toBe(false);
    expect(isProofStatusRewardEligible("violated")).toBe(false);
  });

  it("applyIntegrityRewardGate forces failure and non-conformant snapshots to zero points", () => {
    expect(
      applyIntegrityRewardGate("violated", {
        event_name: "aproof.failure_detected",
        points_awarded: 99,
        eligible_for_rewards: true,
      }),
    ).toEqual({ points_awarded: 0, eligible_for_rewards: false });
    expect(
      applyIntegrityRewardGate("violated", {
        event_name: "aproof.anchor_verified",
        points_awarded: 25,
        eligible_for_rewards: true,
      }),
    ).toEqual({ points_awarded: 0, eligible_for_rewards: false });
    expect(
      applyIntegrityRewardGate("conformant", {
        event_name: "aproof.anchor_verified",
        points_awarded: 25,
        eligible_for_rewards: true,
      }),
    ).toEqual({ points_awarded: 25, eligible_for_rewards: true });
  });
});

describe("Torque ingest slugs", () => {
  it("maps internal dotted event names to Torque underscore slugs", () => {
    expect(torqueIngestEventName("aproof.integration_test")).toBe("aproof_integration_test");
    expect(torqueIngestEventName("aproof.proof_verified")).toBe("aproof_proof_verified");
    expect(torqueIngestEventName("aproof.failure_detected")).toBe("aproof_failure_detected");
    expect(torqueIngestEventName("aproof.runtime_upgrade_verified")).toBe("aproof_runtime_upgrade_verified");
    expect(torqueIngestEventName("aproof.anchor_verified")).toBe("aproof_anchor_verified");
    expect(torqueIngestEventName("aproof.seven_angle_contract_completed")).toBe(
      "aproof_seven_angle_contract_completed",
    );
    expect(torqueIngestEventName("aproof.integrity_campaign_completed")).toBe(
      "aproof_integrity_campaign_completed",
    );
  });

  it("stores underscore torque_event_name on event rows when API base is ingest host", async () => {
    resetTorqueStateForTests();
    vi.stubEnv("TORQUE_ENABLED", "true");
    vi.stubEnv("TORQUE_API_KEY", "test-key");
    vi.stubEnv("TORQUE_CAMPAIGN_ID", "camp-1");
    vi.stubEnv("TORQUE_API_BASE_URL", "https://ingest.torque.so");
    vi.stubEnv("TORQUE_MCP_ENDPOINT", "https://server.torque.so");
    vi.stubEnv("TORQUE_CUSTOM_EVENT_HTTP_PATH", "/events");
    globalThis.fetch = vi.fn(async () =>
      liveTorqueTestResponse({ id: "ok" }, 200, { url: "https://ingest.torque.so/events" }),
    ) as typeof fetch;

    const sid = "00000000-0000-4000-8000-0000000000a1";
    const eid = "00000000-0000-4000-8000-0000000000b1";
    const uid = "00000000-0000-4000-8000-0000000000c1";

    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: baseOverview(),
      proofDigest: "digest-1",
      environmentLabel: "testnet",
    });

    expect(getRecentTorqueEvents().some((x) => x.torque_event_name === "aproof_proof_verified")).toBe(true);
    expect(getRecentTorqueEvents().every((x) => !x.torque_event_name.includes("."))).toBe(true);
    vi.unstubAllEnvs();
    globalThis.fetch = savedGlobalFetch;
  });
});

describe("Torque live emit", () => {
  beforeEach(() => {
    resetTorqueStateForTests();
  });

  afterEach(() => {
    globalThis.fetch = savedGlobalFetch;
    vi.unstubAllEnvs();
  });

  it("returns credentials_missing when live credentials are incomplete", async () => {
    vi.stubEnv("TORQUE_ENABLED", "true");
    vi.stubEnv("TORQUE_API_KEY", "");
    vi.stubEnv("TORQUE_CAMPAIGN_ID", "");

    const res = await emitTorqueCustomEvent(
      {
        event_name: "aproof.proof_verified",
        user_id: "u",
        wallet: "u",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: null,
        proof_digest: null,
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: null,
        solana_cluster: "devnet",
        anchor_tx_signature: "",
        anchor_explorer_url: "",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );
    expect(res.ok).toBe(false);
    expect(res.torque_sync_status).toBe("credentials_missing");
    expect(res.error_message).toMatch(/Live Torque credentials missing/i);
    expect(res.verified_live).toBe(false);
    expect(res.outbound_http_executed).toBe(false);
  });

  it("fails without sandbox mirror when TORQUE_ENABLED=false", async () => {
    vi.stubEnv("TORQUE_ENABLED", "false");
    const res = await emitTorqueCustomEvent(
      {
        event_name: "aproof.proof_verified",
        user_id: "u",
        wallet: "u",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: null,
        proof_digest: null,
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: null,
        solana_cluster: "devnet",
        anchor_tx_signature: "",
        anchor_explorer_url: "",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );
    expect(res.ok).toBe(false);
    expect(res.torque_sync_status).toBe("failed");
    expect(res.verified_live).toBe(false);
    expect(res.outbound_http_executed).toBe(false);
  });

  it("does not fetch when API base URL is loopback (invalid live host)", async () => {
    vi.stubEnv("TORQUE_ENABLED", "true");
    vi.stubEnv("TORQUE_API_KEY", "test-key");
    vi.stubEnv("TORQUE_CAMPAIGN_ID", "camp-1");
    vi.stubEnv("TORQUE_API_BASE_URL", "http://127.0.0.1:9999/api");
    vi.stubEnv("TORQUE_MCP_ENDPOINT", "https://torque.test/mcp");
    vi.stubEnv("TORQUE_CUSTOM_EVENT_HTTP_PATH", "/v1/custom-events");
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as typeof fetch;

    const res = await emitTorqueCustomEvent(
      {
        event_name: "aproof.proof_verified",
        user_id: "u",
        wallet: "u",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: "pid",
        proof_digest: "dig",
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: "pending",
        solana_cluster: "devnet",
        anchor_tx_signature: "sig",
        anchor_explorer_url: "https://ex/s",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );
    expect(fetchMock).not.toHaveBeenCalled();
    expect(res.ok).toBe(false);
    expect(res.verified_live).toBe(false);
    expect(res.error_message).toBe(TORQUE_INVALID_HOST_MESSAGE);
  });

  it("uses outbound fetch for live emit when credentials are complete", async () => {
    stubAllLiveTorqueEnv();
    vi.stubEnv("TORQUE_MODE", "live");
    const calls: string[] = [];
    globalThis.fetch = vi.fn(async (url: string | URL) => {
      calls.push(String(url));
      return liveTorqueTestResponse({ id: "evt-real-1", ok: true }, 200);
    }) as typeof fetch;

    const res = await emitTorqueCustomEvent(
      {
        event_name: "aproof.proof_verified",
        user_id: "u",
        wallet: "u",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: "pid",
        proof_digest: "dig",
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: "pending",
        solana_cluster: "devnet",
        anchor_tx_signature: "sig",
        anchor_explorer_url: "https://ex/s",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );
    expect(res.ok).toBe(true);
    expect(res.torque_sync_status).toBe("success");
    expect(res.verified_live).toBe(true);
    expect(res.outbound_http_executed).toBe(true);
    expect(res.torque_event_id).toBe("evt-real-1");
    expect(res.http_status).toBe(200);
    expect(calls.some((u) => u.includes("torque.test"))).toBe(true);
  });

  it("Torque ingest host uses x-api-key and ingester event body shape", async () => {
    stubAllLiveTorqueEnv();
    vi.stubEnv("TORQUE_API_BASE_URL", "https://ingest.torque.so");
    vi.stubEnv("TORQUE_CUSTOM_EVENT_HTTP_PATH", "/events");
    vi.stubEnv("TORQUE_MCP_ENDPOINT", "https://server.torque.so");

    let reqHeaders: HeadersInit | undefined;
    let rawBody: string | undefined;
    globalThis.fetch = vi.fn(async (_url, init) => {
      reqHeaders = init?.headers as HeadersInit;
      rawBody = String(init?.body ?? "");
      return liveTorqueTestResponse({ id: "evt-ingest-1" }, 200, { url: "https://ingest.torque.so/events" });
    }) as typeof fetch;

    const res = await emitTorqueCustomEvent(
      {
        event_name: "aproof.proof_verified",
        user_id: "u",
        wallet: "So11111111111111111111111111111111111111112",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: "pid",
        proof_digest: "dig",
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: "pending",
        solana_cluster: "devnet",
        anchor_tx_signature: "sig",
        anchor_explorer_url: "https://ex/s",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );

    const h = new Headers(reqHeaders);
    expect(h.get("x-api-key")).toBe("test-key");
    expect(h.get("authorization")).toBeNull();
    const parsed = JSON.parse(rawBody!) as Record<string, unknown>;
    expect(parsed.eventName).toBe("aproof_proof_verified");
    expect(parsed.userPubkey).toBe("So11111111111111111111111111111111111111112");
    expect(typeof parsed.timestamp).toBe("string");
    const data = parsed.data as Record<string, unknown>;
    expect(Object.keys(data).sort()).toEqual(
      ["anchor_status", "points_awarded", "proof_status", "scenario_type", "subject_type", "user_id"].sort(),
    );
    expect(data.eligible_for_rewards).toBeUndefined();
    expect(data.wallet).toBeUndefined();
    expect(data.proof_id).toBeUndefined();
    expect(res.verified_live).toBe(true);
  });

  it("does not treat HTTP 2xx as verified live when final response URL host mismatches", async () => {
    stubAllLiveTorqueEnv();
    globalThis.fetch = vi.fn(async () =>
      liveTorqueTestResponse({ id: "shadow" }, 200, { url: "https://not-torque.test/other" }),
    ) as typeof fetch;
    const res = await emitTorqueCustomEvent(
      {
        event_name: "aproof.proof_verified",
        user_id: "u",
        wallet: "u",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: "pid",
        proof_digest: "dig",
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: "pending",
        solana_cluster: "devnet",
        anchor_tx_signature: "sig",
        anchor_explorer_url: "https://ex/s",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );
    expect(res.ok).toBe(false);
    expect(res.verified_live).toBe(false);
    expect(res.torque_sync_status).toBe("failed");
    expect(res.outbound_http_executed).toBe(true);
  });

  it("payload includes anchor_tx_signature and anchor_explorer_url in properties sent", async () => {
    stubAllLiveTorqueEnv();
    let postedBody: Record<string, unknown> | null = null;
    globalThis.fetch = vi.fn(async (_url, init) => {
      postedBody = JSON.parse(String(init?.body ?? "{}")) as Record<string, unknown>;
      return liveTorqueTestResponse({ id: "1" }, 200);
    }) as typeof fetch;

    await emitTorqueCustomEvent(
      {
        event_name: "aproof.anchor_verified",
        user_id: "u",
        wallet: "u",
        subject_id: "00000000-0000-4000-8000-000000000001",
        subject_type: "model",
        proof_id: "pid",
        proof_digest: "dig",
        scenario_type: "clean_proof",
        proof_status: "conformant",
        anchor_status: "confirmed",
        solana_cluster: "devnet",
        anchor_tx_signature: "sigx",
        anchor_explorer_url: "https://explorer/sx",
        seven_angle_status: "complete",
        points_awarded: 25,
        eligible_for_rewards: true,
        timestamp: new Date().toISOString(),
        environment: "testnet",
        torque_environment: "live",
        source: "aproof",
      },
      getTorqueRuntimeConfig(process.env),
      process.env,
    );
    expect(postedBody).not.toBeNull();
    const props = (postedBody!.properties as Record<string, unknown>);
    expect(props.eligible_for_rewards).toBe(true);
    expect(props.anchor_tx_signature).toBe("sigx");
    expect(props.anchor_explorer_url).toBe("https://explorer/sx");
    expect(props.torque_environment).toBe("live");
  });

  it("failed live response does not award points", async () => {
    stubAllLiveTorqueEnv();
    globalThis.fetch = vi.fn(async () => liveTorqueTestResponse({ message: "nope" }, 500)) as typeof fetch;

    const sid = "00000000-0000-4000-8000-0000000000a1";
    const eid = "00000000-0000-4000-8000-0000000000b1";
    const uid = "00000000-0000-4000-8000-0000000000c1";

    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: baseOverview(),
      proofDigest: "digest-1",
      environmentLabel: "testnet",
    });
    const row = getRecentTorqueEvents().find((x) => x.torque_event_name === "aproof.proof_verified");
    expect(row?.points_awarded ?? 0).toBe(0);
    expect(row?.torque_sync_status).toBe("failed");
    expect(row?.verified_live_torque).toBe(false);
    expect(listUserRewardsForLeaderboard().find((r) => r.user_id === uid)?.total_points ?? 0).toBe(0);
  });
});

describe("syncTorqueRewardState (live HTTP mocked)", () => {
  const sid = "00000000-0000-4000-8000-0000000000a1";
  const eid = "00000000-0000-4000-8000-0000000000b1";
  const uid = "00000000-0000-4000-8000-0000000000c1";

  beforeEach(() => {
    resetTorqueStateForTests();
    stubAllLiveTorqueEnv();
    globalThis.fetch = vi.fn(async () => liveTorqueTestResponse({ id: "ok" }, 200)) as typeof fetch;
  });

  afterEach(() => {
    vi.unstubAllEnvs();
    globalThis.fetch = savedGlobalFetch;
  });

  it("clean proof creates aproof.proof_verified and leaderboard points on success", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: baseOverview(),
      proofDigest: "digest-1",
      environmentLabel: "testnet",
    });
    expect(getRecentTorqueEvents().some((x) => x.torque_event_name === "aproof.proof_verified")).toBe(true);
    expect(
      getRecentTorqueEvents().find((x) => x.torque_event_name === "aproof.proof_verified")?.verified_live_torque,
    ).toBe(true);
    const row = listUserRewardsForLeaderboard().find((r) => r.user_id === uid);
    expect(row?.total_points ?? 0).toBeGreaterThan(0);
  });

  it("failure creates aproof.failure_detected", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "failure",
      environmentId: eid,
      subjectId: sid,
      overview: baseOverview({
        latest_proof_snapshot: {
          proof_id: "pf",
          status: "violated",
          flags: 1,
          delta_detected: true,
          anchor_status: "pending",
        },
        failure_count: 1,
      }),
      proofDigest: null,
      environmentLabel: "testnet",
    });
    expect(getRecentTorqueEvents().some((x) => x.torque_event_name === "aproof.failure_detected")).toBe(true);
  });

  it("failure live sync keeps total_points at 0 but increments failures_detected", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "failure",
      environmentId: eid,
      subjectId: sid,
      overview: baseOverview({
        latest_proof_snapshot: {
          proof_id: "pf",
          status: "violated",
          flags: 1,
          delta_detected: true,
          anchor_status: "pending",
        },
        failure_count: 1,
        angles_summary: [],
      }),
      proofDigest: null,
      environmentLabel: "testnet",
    });
    const row = getRecentTorqueEvents().find((x) => x.torque_event_name === "aproof.failure_detected");
    expect(row?.points_awarded).toBe(0);
    expect(row?.verified_live_torque).toBe(true);
    expect(row?.eligible_for_rewards).toBe(false);
    const ru = listUserRewardsForLeaderboard().find((r) => r.user_id === uid);
    expect(ru?.total_points ?? 0).toBe(0);
    expect(ru?.failures_detected ?? 0).toBe(1);
  });

  it("version update creates aproof.runtime_upgrade_verified", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "version_update",
      environmentId: eid,
      subjectId: sid,
      overview: baseOverview(),
      proofDigest: "digest-v",
      environmentLabel: "testnet",
    });
    expect(getRecentTorqueEvents().some((x) => x.torque_event_name === "aproof.runtime_upgrade_verified")).toBe(
      true,
    );
  });

  it("clean proof with Solana devnet anchor + seven angles awards 70 points", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "digest-1",
      environmentLabel: "testnet",
    });
    expect(listUserRewardsForLeaderboard().find((r) => r.user_id === uid)?.total_points ?? 0).toBe(70);
  });

  it("runtime upgrade alone (no campaign) awards 80 points", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "version_update",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "digest-v",
      environmentLabel: "testnet",
    });
    expect(listUserRewardsForLeaderboard().find((r) => r.user_id === uid)?.total_points ?? 0).toBe(80);
  });

  it("failure after clean does not increase points; violated snapshots have zero in payload viewer", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "d1",
      environmentLabel: "testnet",
    });
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "failure",
      environmentId: eid,
      subjectId: sid,
      overview: overviewViolatedWithDevnetAnchor(),
      proofDigest: null,
      environmentLabel: "testnet",
    });
    expect(listUserRewardsForLeaderboard().find((r) => r.user_id === uid)?.total_points ?? 0).toBe(70);
    for (const p of getLatestPayloadsSnapshot()) {
      if ((p as { proof_status?: string }).proof_status === "violated") {
        expect((p as { points_awarded?: number }).points_awarded).toBe(0);
        expect((p as { eligible_for_rewards?: boolean }).eligible_for_rewards).toBe(false);
      }
    }
  });

  it("full trilogy clean → failure → runtime upgrade totals 250 with one campaign row", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "d1",
      environmentLabel: "testnet",
    });
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "failure",
      environmentId: eid,
      subjectId: sid,
      overview: overviewViolatedWithDevnetAnchor(),
      proofDigest: null,
      environmentLabel: "testnet",
    });
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "version_update",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "dv",
      environmentLabel: "testnet",
    });
    expect(listUserRewardsForLeaderboard().find((r) => r.user_id === uid)?.total_points ?? 0).toBe(250);
    const integrityRows = getRecentTorqueEvents().filter((x) => x.torque_event_name.includes("integrity_campaign"));
    expect(integrityRows.length).toBe(1);
    expect(integrityRows[0]?.points_awarded).toBe(100);
  });

  it("second runtime upgrade after campaign does not grant a second integrity bonus", async () => {
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "clean_proof",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "d1",
      environmentLabel: "testnet",
    });
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "failure",
      environmentId: eid,
      subjectId: sid,
      overview: overviewViolatedWithDevnetAnchor(),
      proofDigest: null,
      environmentLabel: "testnet",
    });
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "version_update",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "dv",
      environmentLabel: "testnet",
    });
    await syncTorqueRewardState({
      userId: uid,
      demoAction: "version_update",
      environmentId: eid,
      subjectId: sid,
      overview: overviewConformantWithDevnetAnchor(),
      proofDigest: "dv2",
      environmentLabel: "testnet",
    });
    expect(listUserRewardsForLeaderboard().find((r) => r.user_id === uid)?.total_points ?? 0).toBe(330);
    expect(
      getRecentTorqueEvents().filter((x) => x.torque_event_name.includes("integrity_campaign")).length,
    ).toBe(1);
  });
});
