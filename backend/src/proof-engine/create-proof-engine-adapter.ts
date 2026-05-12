import type { ProofEngineAdapter } from "./ProofEngineAdapter.js";
import { PublicDemoProofEngineAdapter } from "./PublicDemoProofEngineAdapter.js";
import { RemoteProofEngineAdapter } from "./RemoteProofEngineAdapter.js";
import { getRemoteEngineConfig, resolveProofEngineMode } from "./proof-engine-types.js";

/** Always returns an adapter — remote when API URL+key are set, otherwise public fixtures. */
export function createProofEngineAdapter(env: NodeJS.ProcessEnv = process.env): ProofEngineAdapter {
  if (resolveProofEngineMode(env) === "remote") {
    const cfg = getRemoteEngineConfig(env)!;
    return new RemoteProofEngineAdapter(cfg.baseUrl, cfg.apiKey);
  }
  return new PublicDemoProofEngineAdapter();
}

export function describeProofEngineIntegration(env: NodeJS.ProcessEnv = process.env): {
  mode: ReturnType<typeof resolveProofEngineMode>;
  adapter: ProofEngineAdapter;
  adapter_kind: "remote" | "public_fixture";
  remote_configured: boolean;
  disclaimer?: string;
} {
  const mode = resolveProofEngineMode(env);
  const adapter = createProofEngineAdapter(env);
  const adapter_kind = adapter.mode === "remote" ? "remote" : "public_fixture";
  return {
    mode,
    adapter,
    adapter_kind,
    remote_configured: getRemoteEngineConfig(env) !== null,
    disclaimer: adapter_kind === "public_fixture" ? PublicDemoProofEngineAdapter.DISCLAIMER : undefined,
  };
}
