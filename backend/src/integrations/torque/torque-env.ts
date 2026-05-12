/**
 * Torque integration env — live Torque only (AProof × Torque).
 */

export type TorqueRuntimeConfig = {
  enabled: boolean;
  /** Always `live`; invalid/missing modes are surfaced via {@link getTorqueConfigViolation}. */
  mode: "live";
  apiKey: string | null;
  campaignId: string | null;
  /**
   * Base URL for custom event HTTP POST (typically `https://ingest.torque.so`).
   * Joined with {@link customEventPath}.
   */
  apiBaseUrl: string | null;
  /**
   * Base URL for Torque REST calls (e.g. leaderboard). When `apiBaseUrl` is the ingester,
   * defaults to {@link mcpEndpoint} or `TORQUE_API_URL` so `/v1/campaigns/...` does not hit ingest.
   */
  restApiBaseUrl: string | null;
  /** Path appended to apiBaseUrl when not absolute; default `/v1/custom-events`. */
  customEventPath: string;
  mcpEndpoint: string | null;
  /** Optional platform UI origin (e.g. https://platform.torque.so) — reserved for diagnostics; not sent in requests. */
  platformUrl: string | null;
};

export type TorqueConfigViolation =
  | { code: "disabled" }
  | { code: "invalid_mode"; raw: string }
  | null;

function truthyEnv(v: string | undefined): boolean {
  return v === "1" || v?.toLowerCase() === "true";
}

export const TORQUE_LIVE_CREDENTIALS_ERROR = "Live Torque credentials missing. Event was not sent.";

export const TORQUE_INVALID_MODE_ERROR_MSG =
  'Invalid TORQUE_MODE. Only "live" is supported — omit TORQUE_MODE or set TORQUE_MODE=live.';

export const TORQUE_DISABLED_ERROR_MSG = "Live Torque requires TORQUE_ENABLED=true.";

export const TORQUE_INVALID_HOST_MESSAGE = "Invalid Torque Host Configuration";

/** Auth / API secret: `TORQUE_API_KEY` or MCP-style `TORQUE_API_TOKEN` (never logged). */
export function resolveTorqueApiKey(env: NodeJS.ProcessEnv = process.env): string {
  const fromKey = (env.TORQUE_API_KEY ?? "").trim();
  if (fromKey.length > 0) return fromKey;
  return (env.TORQUE_API_TOKEN ?? "").trim();
}

/**
 * True when custom events should use Torque's HTTP ingester contract
 * (`POST …/events`, `x-api-key`, body `userPubkey` / `timestamp` / `eventName` / `data`).
 * Source: `@torque-labs/mcp` published defaults (`TORQUE_INGESTER_URL` → https://ingest.torque.so).
 */
export function isTorqueIngestApiBaseUrl(apiBaseUrl: string | null | undefined): boolean {
  if (!apiBaseUrl) return false;
  try {
    const h = new URL(apiBaseUrl).hostname.toLowerCase();
    return h === "ingest.torque.so" || h.endsWith(".ingest.torque.so");
  } catch {
    return false;
  }
}

/**
 * Reject loopback and obvious non-production Torque targets so they cannot be shown as verified live sync.
 */
export function validateLiveTorqueApiBaseUrl(
  apiBaseUrl: string,
): { ok: true; hostname: string } | { ok: false; message: string } {
  let url: URL;
  try {
    url = new URL(apiBaseUrl);
  } catch {
    return { ok: false, message: TORQUE_INVALID_HOST_MESSAGE };
  }
  const host = url.hostname.toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "::1" ||
    host.endsWith(".localhost")
  ) {
    return { ok: false, message: TORQUE_INVALID_HOST_MESSAGE };
  }
  if (host === "mock" || host.startsWith("mock.") || host.includes(".mock.")) {
    return { ok: false, message: TORQUE_INVALID_HOST_MESSAGE };
  }
  if (host === "fake" || host.startsWith("fake.") || host.includes(".fake.")) {
    return { ok: false, message: TORQUE_INVALID_HOST_MESSAGE };
  }
  if (host === "example.com" || host === "example.org" || host === "example.net") {
    return { ok: false, message: TORQUE_INVALID_HOST_MESSAGE };
  }
  return { ok: true, hostname: url.hostname };
}

export function getTorqueConfigViolation(env: NodeJS.ProcessEnv = process.env): TorqueConfigViolation {
  if (!truthyEnv(env.TORQUE_ENABLED ?? "true")) {
    return { code: "disabled" };
  }
  const raw = env.TORQUE_MODE?.trim() ?? "";
  if (raw === "") return null;
  if (raw.toLowerCase() === "live") return null;
  return { code: "invalid_mode", raw };
}

export function formatTorqueConfigViolationMessage(v: TorqueConfigViolation): string | null {
  if (!v) return null;
  if (v.code === "disabled") return TORQUE_DISABLED_ERROR_MSG;
  return `${TORQUE_INVALID_MODE_ERROR_MSG} (got "${v.raw}")`;
}

/**
 * All values must be present for outbound Live Torque calls (strict checklist).
 */
export function liveTorqueCredentialsConfigured(_cfg: TorqueRuntimeConfig, env: NodeJS.ProcessEnv = process.env): boolean {
  if (!resolveTorqueApiKey(env) || !(env.TORQUE_CAMPAIGN_ID ?? "").trim()) return false;
  if (!(env.TORQUE_API_BASE_URL ?? "").trim()) return false;
  if (!(env.TORQUE_MCP_ENDPOINT ?? "").trim()) return false;
  if (!(env.TORQUE_CUSTOM_EVENT_HTTP_PATH ?? "").trim()) return false;
  return true;
}

export function getTorqueRuntimeConfig(env: NodeJS.ProcessEnv = process.env): TorqueRuntimeConfig {
  const pathRaw = (env.TORQUE_CUSTOM_EVENT_HTTP_PATH ?? "").trim();
  const customEventPath =
    pathRaw.length === 0
      ? "/v1/custom-events"
      : pathRaw.startsWith("/")
        ? pathRaw
        : `/${pathRaw}`;
  const apiBaseUrl = env.TORQUE_API_BASE_URL?.trim() || null;
  const mcpEndpoint = env.TORQUE_MCP_ENDPOINT?.trim() || null;
  const explicitRest = (env.TORQUE_API_URL ?? "").trim();
  const restApiBaseUrl =
    explicitRest ||
    (apiBaseUrl && isTorqueIngestApiBaseUrl(apiBaseUrl) && mcpEndpoint ? mcpEndpoint : null) ||
    apiBaseUrl;
  return {
    enabled: truthyEnv(env.TORQUE_ENABLED ?? "true"),
    mode: "live",
    apiKey: resolveTorqueApiKey(env) || null,
    campaignId: env.TORQUE_CAMPAIGN_ID?.trim() || null,
    apiBaseUrl,
    restApiBaseUrl,
    customEventPath,
    mcpEndpoint,
    platformUrl: env.TORQUE_PLATFORM_URL?.trim() || null,
  };
}
