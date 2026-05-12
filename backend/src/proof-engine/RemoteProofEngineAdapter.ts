import type { ProofEngineAdapter } from "./ProofEngineAdapter.js";

function joinUrl(base: string, path: string): string {
  const b = base.replace(/\/+$/, "");
  const p = path.startsWith("/") ? path : `/${path}`;
  return `${b}${p}`;
}

/**
 * Calls a **private** hosted AProof Engine API. Contract paths are stable relative URLs documented in
 * `docs/public-architecture.md`. Never log the API key.
 */
export class RemoteProofEngineAdapter implements ProofEngineAdapter {
  readonly mode = "remote" as const;
  readonly publicDescription =
    "Remote proof engine via APROOF_ENGINE_API_URL — proprietary evaluation runs outside this repo.";

  constructor(
    private readonly baseUrl: string,
    private readonly apiKey: string,
  ) {}

  private headers(): Record<string, string> {
    return {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: `Bearer ${this.apiKey}`,
    };
  }

  private async getJson(path: string): Promise<unknown> {
    const res = await fetch(joinUrl(this.baseUrl, path), { headers: this.headers() });
    if (!res.ok) {
      throw new Error(`RemoteProofEngineAdapter GET ${path} failed: ${res.status}`);
    }
    return res.json() as Promise<unknown>;
  }

  private async postJson(path: string, body: unknown): Promise<unknown> {
    const res = await fetch(joinUrl(this.baseUrl, path), {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      throw new Error(`RemoteProofEngineAdapter POST ${path} failed: ${res.status}`);
    }
    return res.json() as Promise<unknown>;
  }

  async runScenario(input: {
    scenarioKey: string;
    organizationId?: string;
    environmentId?: string;
    subjectId?: string;
    context?: Record<string, unknown>;
  }): Promise<unknown> {
    return this.postJson("/v1/integration/scenarios/run", {
      scenario_key: input.scenarioKey,
      organization_id: input.organizationId,
      environment_id: input.environmentId,
      subject_id: input.subjectId,
      context: input.context ?? {},
    });
  }

  async getSubjectOverview(input: {
    subjectId: string;
    organizationId: string;
    environmentId: string;
  }): Promise<unknown | null> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    const data = await this.getJson(
      `/v1/integration/subjects/${encodeURIComponent(input.subjectId)}/overview?${q.toString()}`,
    );
    return data;
  }

  async getProofs(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    return this.getJson(`/v1/integration/subjects/${encodeURIComponent(input.subjectId)}/proofs?${q.toString()}`);
  }

  async getProofById(input: {
    proofId: string;
    organizationId: string;
    environmentId: string;
  }): Promise<unknown | null> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    return this.getJson(`/v1/integration/proofs/${encodeURIComponent(input.proofId)}?${q.toString()}`);
  }

  async getEvents(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    return this.getJson(`/v1/integration/subjects/${encodeURIComponent(input.subjectId)}/events?${q.toString()}`);
  }

  async getFailures(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    return this.getJson(`/v1/integration/subjects/${encodeURIComponent(input.subjectId)}/failures?${q.toString()}`);
  }

  async getTraceability(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    return this.getJson(
      `/v1/integration/subjects/${encodeURIComponent(input.subjectId)}/traceability?${q.toString()}`,
    );
  }

  async getBaselines(input: { subjectId: string; organizationId: string; environmentId: string }): Promise<unknown> {
    const q = new URLSearchParams({
      organization_id: input.organizationId,
      environment_id: input.environmentId,
    });
    return this.getJson(`/v1/integration/subjects/${encodeURIComponent(input.subjectId)}/baselines?${q.toString()}`);
  }
}
