import type { FastifyInstance } from "fastify";
import type { ProofEngineAdapter } from "../proof-engine/ProofEngineAdapter.js";
import { asSubjectOverview } from "../dto/subject-overview.js";
import {
  buildTorqueCampaignGetResponse,
  normalizeTorqueUserId,
} from "../integrations/torque/torque-campaign-http.js";
import {
  getLatestTorquePayloads,
  getRecentTorqueEvents,
  getTorqueFrictionLog,
  getTorqueLeaderboard,
  sendTorqueTestPing,
  syncTorqueRewardState,
  updateTorqueFrictionLog,
} from "../integrations/torque/TorqueAdapter.js";
import type { TorqueFrictionEntry } from "../integrations/torque/torque-state.js";
import { getTorqueRuntimeConfig } from "../integrations/torque/torque-env.js";
import { isDemoSandboxAction } from "../dto/sandbox-actions.js";
import type { DemoMemSession } from "../session-memory.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function registerTorqueApiRoutes(
  app: FastifyInstance,
  getAdapter: () => ProofEngineAdapter,
  authenticateSession: (
    request: { headers: { cookie?: string } },
    reply: { status: (code: number) => { send: (b: unknown) => void } },
  ) => Promise<DemoMemSession | null>,
): void {
  app.get("/torque/campaign", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send(buildTorqueCampaignGetResponse(session.userId));
  });

  app.get("/torque/leaderboard", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    const { rows, source_note } = await getTorqueLeaderboard();
    return reply.status(200).send({ rows, source_note });
  });

  app.get("/torque/events/recent", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ items: getRecentTorqueEvents() });
  });

  app.get("/torque/events/latest-payload", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ payloads: getLatestTorquePayloads() });
  });

  app.post("/torque/friction", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    const body = request.body as { entries?: TorqueFrictionEntry[] } | undefined;
    if (!body?.entries || !Array.isArray(body.entries)) {
      return reply.status(400).send({ ok: false, error: "entries[] required." });
    }
    updateTorqueFrictionLog(body.entries);
    return reply.status(200).send({ ok: true, entries: getTorqueFrictionLog() });
  });

  app.post("/torque/sync-proof", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    const body = request.body as Record<string, unknown> | undefined;
    const proofId = typeof body?.proof_id === "string" ? body.proof_id.trim() : "";
    const subjectId = typeof body?.subject_id === "string" ? body.subject_id.trim() : "";
    const scenario = typeof body?.scenario_type === "string" ? body.scenario_type.trim() : "clean_proof";

    if (!UUID_RE.test(subjectId)) {
      return reply.status(400).send({ ok: false, error: "subject_id (UUID) required." });
    }
    const known = new Set(Object.values(session.subjectIdsByRail));
    if (!known.has(subjectId)) {
      return reply.status(404).send({ ok: false, error: "Subject not found." });
    }
    if (!isDemoSandboxAction(scenario)) {
      return reply.status(400).send({ ok: false, error: "invalid scenario_type." });
    }

    const adapter = getAdapter();
    const raw = await adapter.getSubjectOverview({
      subjectId,
      organizationId: session.organizationId,
      environmentId: session.environmentId,
    });
    const overview = asSubjectOverview(raw);
    if (!overview) {
      return reply.status(404).send({ ok: false, error: "Overview not available." });
    }

    let digest: string | null = null;
    const pid = proofId && UUID_RE.test(proofId) ? proofId : overview.latest_proof_snapshot.proof_id;
    if (pid) {
      const p = await adapter.getProofById({
        proofId: pid,
        organizationId: session.organizationId,
        environmentId: session.environmentId,
      });
      if (p && typeof p === "object" && "proof_digest" in p) {
        const d = (p as { proof_digest?: unknown }).proof_digest;
        digest = typeof d === "string" ? d : null;
      }
    }

    await syncTorqueRewardState({
      userId: normalizeTorqueUserId(session.userId),
      demoAction: scenario,
      environmentId: session.environmentId,
      subjectId,
      overview,
      proofDigest: digest,
      environmentLabel: session.environmentName,
    });

    return reply.status(200).send({ ok: true });
  });

  app.post("/torque/test-event", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    const cfg = getTorqueRuntimeConfig();
    const result = await sendTorqueTestPing(normalizeTorqueUserId(session.userId), cfg);
    return reply.status(200).send(result);
  });
}
