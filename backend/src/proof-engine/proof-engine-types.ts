/**
 * Public demo repo: only `remote` (private hosted engine) or `public_fixture` (labeled fixtures).
 * There is no embedded engine in this repository.
 */
export type ProofEngineMode = "remote" | "public_fixture";

export function resolveProofEngineMode(env: NodeJS.ProcessEnv = process.env): ProofEngineMode {
  const preferFixture = (env.APROOF_ENGINE_USE_FIXTURE ?? "").trim();
  if (preferFixture === "1" || preferFixture.toLowerCase() === "true") return "public_fixture";
  if (getRemoteEngineConfig(env)) return "remote";
  return "public_fixture";
}

export function getRemoteEngineConfig(env: NodeJS.ProcessEnv = process.env): { baseUrl: string; apiKey: string } | null {
  const baseUrl = (env.APROOF_ENGINE_API_URL ?? "").trim().replace(/\/+$/, "");
  const apiKey = (env.APROOF_ENGINE_API_KEY ?? "").trim();
  if (!baseUrl || !apiKey) return null;
  return { baseUrl, apiKey };
}
