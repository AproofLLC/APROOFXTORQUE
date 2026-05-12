import { randomUUID } from "node:crypto";
import Fastify from "fastify";
import cors from "@fastify/cors";
import { createProofEngineAdapter, describeProofEngineIntegration } from "./proof-engine/index.js";
import { asSubjectOverview } from "./dto/subject-overview.js";
import {
  DEMO_SUBJECT_RAIL_ORDER,
  isDemoSandboxAction,
  isSandboxScenarioTemplate,
  type RailType,
} from "./dto/sandbox-actions.js";
import { buildSandboxSessionSuccessBody } from "./http/sandbox-session-response.js";
import {
  buildSessionSetCookieHeader,
  createDemoSession,
  extractSessionToken,
  getDemoSession,
  type DemoMemSession,
} from "./session-memory.js";
import { buildSubjectIdsByRail, demoSandboxSubjectId } from "./lib/sandbox-ids.js";
import { recordFixtureDemoAction, clearFixtureDemoActions } from "./lib/fixture-target-store.js";
import { syncTorqueRewardState } from "./integrations/torque/TorqueAdapter.js";
import { normalizeTorqueUserId } from "./integrations/torque/torque-user-id.js";
import { registerTorqueApiRoutes } from "./routes/torque-api.js";

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function listItems(data: unknown): unknown[] {
  if (Array.isArray(data)) return data;
  if (data && typeof data === "object" && "items" in data && Array.isArray((data as { items: unknown }).items)) {
    return (data as { items: unknown[] }).items;
  }
  return [];
}

function pagedItems(data: unknown, limit = 100, offset = 0) {
  const items = listItems(data);
  return {
    items,
    page: { limit, offset, total: items.length },
  };
}

export async function buildServer() {
  const app = Fastify({ logger: true });
  await app.register(cors, { origin: true, credentials: true });

  const getAdapter = () => createProofEngineAdapter(process.env);

  const authenticateSession = async (
    request: { headers: { cookie?: string } },
    reply: { status: (c: number) => { send: (b: unknown) => void } },
  ): Promise<DemoMemSession | null> => {
    const tok = extractSessionToken(request.headers.cookie);
    const session = getDemoSession(tok);
    if (!session) {
      reply.status(401).send({ authenticated: false, error: "Unauthorized" });
      return null;
    }
    return session;
  };

  app.get("/health", async (_req, reply) => reply.status(200).send({ ok: true, service: "aproof-torque-public-demo" }));

  app.get("/public/integration/proof-engine", async (_req, reply) => {
    const d = describeProofEngineIntegration();
    return reply.status(200).send({
      ok: true,
      proof_engine_mode: d.mode,
      adapter_kind: d.adapter_kind,
      remote_engine_configured: d.remote_configured,
      public_description: d.adapter.publicDescription,
      fixture_disclaimer: d.disclaimer ?? null,
      docs: { readme: "README.md", architecture: "docs/public-architecture.md" },
    });
  });

  app.get("/auth/session", async (request, reply) => {
    const session = getDemoSession(extractSessionToken(request.headers.cookie));
    if (!session) {
      return reply.status(200).send({ authenticated: false });
    }
    return reply.status(200).send({
      user_id: session.userId,
      organization_id: session.organizationId,
      environment_id: session.environmentId,
      environment: session.environmentName,
      environment_mode: "testnet",
      has_subject: true,
      subject_id: session.primarySubjectId,
      expires_at: new Date(session.expiresAtMs).toISOString(),
    });
  });

  app.post("/auth/sign-out", async (_request, reply) => {
    reply.header(
      "set-cookie",
      "aproof_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0",
    );
    return reply.status(200).send({ ok: true });
  });

  app.post("/auth/sign-in", async (_request, reply) =>
    reply.status(501).send({ ok: false, error: "Use POST /sandbox/session for the public demo." }),
  );
  app.post("/auth/sign-up", async (_request, reply) =>
    reply.status(501).send({ ok: false, error: "Use POST /sandbox/session for the public demo." }),
  );

  /** --- Sandbox session (demo entry) --- */
  app.post("/sandbox/session", async (request, reply) => {
    const body = request.body as Record<string, unknown> | undefined;
    const templateRaw = body?.template;
    const template =
      typeof templateRaw === "string" && templateRaw.trim().length > 0 ? templateRaw.trim() : undefined;
    if (template !== undefined && !isSandboxScenarioTemplate(template)) {
      return reply.status(400).send({ ok: false, error: "Unknown sandbox template." });
    }

    const userId = randomUUID();
    const organizationId = randomUUID();
    const environmentId = randomUUID();
    const { subject_ids_by_rail, primary_subject_id, subject_ids } = buildSubjectIdsByRail(environmentId);

    const session = createDemoSession({
      userId,
      organizationId,
      environmentId,
      environmentName: "testnet",
      subjectIdsByRail: subject_ids_by_rail,
      primarySubjectId: primary_subject_id,
    });

    reply.header("set-cookie", buildSessionSetCookieHeader(session.token));

    const adapter = getAdapter();
    if (template) {
      await adapter.runScenario({
        scenarioKey: template,
        organizationId,
        environmentId,
        context: { phase: "sandbox_session" },
      });
    }

    const expires_at = new Date(session.expiresAtMs).toISOString();
    if (template) {
      return reply.status(201).send(
        buildSandboxSessionSuccessBody({
          user_id: userId,
          organization_id: organizationId,
          environment_id: environmentId,
          expires_at,
          bootstrap: {
            template,
            primary_subject_id,
            subject_ids,
            subject_ids_by_rail,
          },
        }),
      );
    }

    return reply.status(201).send(
      buildSandboxSessionSuccessBody({
        user_id: userId,
        organization_id: organizationId,
        environment_id: environmentId,
        expires_at,
      }),
    );
  });

  /** --- Sandbox reset --- */
  app.post("/sandbox/reset", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;

    const body = request.body as Record<string, unknown> | undefined;
    const templateRaw = body?.template;
    const template =
      typeof templateRaw === "string" && templateRaw.trim().length > 0 ? templateRaw.trim() : "";
    if (!isSandboxScenarioTemplate(template)) {
      return reply.status(400).send({ ok: false, error: "A valid sandbox template is required." });
    }

    const demoActionRaw = body?.demo_action;
    const demoRailRaw = body?.demo_rail;
    const hasTargeted =
      demoActionRaw !== undefined && demoActionRaw !== null && String(demoActionRaw).trim() !== "";

    const adapter = getAdapter();

    if (hasTargeted) {
      const demo_action = String(demoActionRaw).trim();
      if (!isDemoSandboxAction(demo_action)) {
        return reply.status(400).send({ ok: false, error: "invalid demo_action." });
      }
      if (template !== "demo_all_rails") {
        return reply.status(400).send({ ok: false, error: "Targeted replay requires demo_all_rails." });
      }
      const railStr = typeof demoRailRaw === "string" ? demoRailRaw.trim() : "";
      if (!railStr || !(DEMO_SUBJECT_RAIL_ORDER as readonly string[]).includes(railStr)) {
        return reply.status(400).send({ ok: false, error: "invalid demo_rail." });
      }
      const demo_rail = railStr as RailType;

      await adapter.runScenario({
        scenarioKey: template,
        organizationId: session.organizationId,
        environmentId: session.environmentId,
        context: { demo_rail, demo_action, targeted: true },
      });

      if (adapter.mode === "public_fixture") {
        const subjectIdForTorque = demoSandboxSubjectId(session.environmentId, demo_rail);
        recordFixtureDemoAction(subjectIdForTorque, demo_action);
      }

      const rawOv = await adapter.getSubjectOverview({
        subjectId: demoSandboxSubjectId(session.environmentId, demo_rail),
        organizationId: session.organizationId,
        environmentId: session.environmentId,
      });
      const overview = asSubjectOverview(rawOv);
      if (overview) {
        try {
          await syncTorqueRewardState({
            userId: normalizeTorqueUserId(session.userId),
            demoAction: demo_action,
            environmentId: session.environmentId,
            subjectId: demoSandboxSubjectId(session.environmentId, demo_rail),
            overview,
            proofDigest: null,
            environmentLabel: session.environmentName,
          });
        } catch (err) {
          request.log.warn({ err }, "torque sync after scenario failed");
        }
      }

      const { subject_ids_by_rail, primary_subject_id, subject_ids } = buildSubjectIdsByRail(
        session.environmentId,
      );
      return reply.status(200).send({
        ok: true,
        sandbox: true,
        template,
        primary_subject_id,
        subject_ids,
        subject_ids_by_rail,
      });
    }

    clearFixtureDemoActions();
    await adapter.runScenario({
      scenarioKey: template,
      organizationId: session.organizationId,
      environmentId: session.environmentId,
      context: { phase: "full_reset" },
    });

    const { subject_ids_by_rail, primary_subject_id, subject_ids } = buildSubjectIdsByRail(
      session.environmentId,
    );
    return reply.status(200).send({
      ok: true,
      sandbox: true,
      template,
      primary_subject_id,
      subject_ids,
      subject_ids_by_rail,
    });
  });

  const demoStateCache = new Map<string, { data: unknown; expiresAt: number }>();

  app.get("/sandbox/demo-state", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;

    const cacheKey = `${session.organizationId}:${session.environmentId}`;
    const cached = demoStateCache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      return reply.status(200).send(cached.data);
    }

    const adapter = getAdapter();
    const subjectsByRail: Record<string, unknown> = {};
    const overviews: Record<string, unknown> = {};

    for (const rail of DEMO_SUBJECT_RAIL_ORDER) {
      const subjectId = demoSandboxSubjectId(session.environmentId, rail);
      const raw = await adapter.getSubjectOverview({
        subjectId,
        organizationId: session.organizationId,
        environmentId: session.environmentId,
      });
      if (raw) {
        subjectsByRail[rail] = { subject_id: subjectId, rail };
        overviews[rail] = raw;
      }
    }

    const responseData = {
      ok: true,
      sandbox: true,
      session: {
        organization_id: session.organizationId,
        environment_id: session.environmentId,
        environment_name: session.environmentName,
      },
      subjects_by_rail: subjectsByRail,
      overviews,
    };
    demoStateCache.set(cacheKey, { data: responseData, expiresAt: Date.now() + 3000 });
    return reply.status(200).send(responseData);
  });

  /** --- Subjects (delegate to engine) --- */
  app.get("/subjects", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;

    const adapter = getAdapter();
    const all = DEMO_SUBJECT_RAIL_ORDER.map((rail) => {
      const subject_id = session.subjectIdsByRail[rail] ?? demoSandboxSubjectId(session.environmentId, rail);
      return {
        subject_id,
        subject_type: rail,
        organization_id: session.organizationId,
        environment_id: session.environmentId,
        environment: session.environmentName,
        external_key: null,
        created_at: new Date().toISOString(),
        latest_event_timestamp: null as string | null,
        latest_proof_timestamp: null as string | null,
        latest_anchor_timestamp: null as string | null,
      };
    });

    let items = all;
    for (const s of all) {
      const raw = await adapter.getSubjectOverview({
        subjectId: s.subject_id,
        organizationId: session.organizationId,
        environmentId: session.environmentId,
      });
      const o = asSubjectOverview(raw);
      if (o?.subject_header) {
        s.latest_event_timestamp = o.subject_header.latest_event_timestamp;
        s.latest_proof_timestamp = o.subject_header.latest_proof_timestamp;
        s.latest_anchor_timestamp = o.subject_header.latest_anchor_timestamp;
      }
    }

    return reply.status(200).send({
      items,
      page: { limit: items.length, offset: 0, total: items.length },
    });
  });

  app.get("/subjects/:subjectId/overview", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    const subjectId = (request.params as { subjectId: string }).subjectId;
    if (!UUID_RE.test(subjectId)) {
      return reply.status(400).send({ error: "invalid subject id" });
    }
    const raw = await getAdapter().getSubjectOverview({
      subjectId,
      organizationId: session.organizationId,
      environmentId: session.environmentId,
    });
    if (!raw) return reply.status(404).send({ error: "not found" });
    return reply.status(200).send(raw);
  });

  const proxyRead = (pathSuffix: string) => {
    app.get(`/subjects/:subjectId/${pathSuffix}`, async (request, reply) => {
      const session = await authenticateSession(request, reply);
      if (!session) return;
      const subjectId = (request.params as { subjectId: string }).subjectId;
      if (!UUID_RE.test(subjectId)) {
        return reply.status(400).send({ error: "invalid subject id" });
      }
      const adapter = getAdapter();
      const base = { subjectId, organizationId: session.organizationId, environmentId: session.environmentId };
      let data: unknown;
      if (pathSuffix === "proofs") data = await adapter.getProofs(base);
      else if (pathSuffix === "events") data = await adapter.getEvents(base);
      else if (pathSuffix === "failures") data = await adapter.getFailures(base);
      else if (pathSuffix === "baselines") data = await adapter.getBaselines(base);
      else data = { items: [] };

      return reply.status(200).send(pagedItems(data));
    });
  };

  proxyRead("proofs");
  proxyRead("events");
  proxyRead("failures");
  proxyRead("baselines");

  app.get("/subjects/:subjectId/integration-bootstrap", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    const subjectId = (request.params as { subjectId: string }).subjectId;
    if (!UUID_RE.test(subjectId)) {
      return reply.status(400).send({ error: "invalid subject id" });
    }
    const railEntry = Object.entries(session.subjectIdsByRail).find(([, id]) => id === subjectId);
    const subject_type = railEntry?.[0] ?? "model";
    return reply.status(200).send({
      organization_id: session.organizationId,
      environment_id: session.environmentId,
      subject_id: subjectId,
      subject_type,
      source_type_key: "public_demo",
      starter_payload: {},
      integration_status: {
        baselines_ready: true,
        mapping_ready: true,
        api_key_present: false,
      },
    });
  });

  app.get("/subjects/:subjectId/lineages", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ items: [], page: { limit: 20, offset: 0, total: 0 } });
  });

  app.get("/subjects/:subjectId/mappings", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ items: [] });
  });

  app.get("/subjects/:subjectId/integration-status", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ ok: true, connected: false, fixture: true });
  });

  app.get("/subjects/:subjectId/user-logs/summary", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ total: 0, last_occurred_at: null });
  });

  app.get("/subjects/:subjectId/user-logs", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ items: [], page: { limit: 20, offset: 0, total: 0 } });
  });

  app.get("/settings/account", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({
      email: `demo-${session.userId.slice(0, 8)}@aproof.public.demo`,
      name: "Demo User",
    });
  });

  app.get("/settings/environment", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({
      name: session.environmentName,
      mode: "testnet",
      environment_id: session.environmentId,
    });
  });

  app.get("/settings/organization", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ name: "Public Demo Org", organization_id: session.organizationId });
  });

  app.get("/settings/api", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ keys: [] });
  });

  app.get("/settings/organization/users", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ users: [] });
  });

  app.patch("/settings/account", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ ok: true });
  });

  app.patch("/settings/environment", async (request, reply) => {
    const session = await authenticateSession(request, reply);
    if (!session) return;
    return reply.status(200).send({ ok: true });
  });

  registerTorqueApiRoutes(app, getAdapter, authenticateSession);

  app.post("/events", async (_request, reply) => {
    return reply.status(501).send({
      error:
        "POST /events ingest is not implemented in the public integration shell — use your private AProof engine deployment.",
    });
  });

  app.get("/events/:eventId", async (request, reply) => {
    const eventId = (request.params as { eventId: string }).eventId;
    return reply.status(404).send({ error: "event not found", event_id: eventId });
  });

  return app;
}
