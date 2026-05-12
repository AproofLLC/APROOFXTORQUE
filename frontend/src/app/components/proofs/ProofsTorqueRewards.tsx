import { useEffect, useState } from "react";
import type { TorqueFrictionEntry, TorqueLiveDiagnostics, TorqueUserStats } from "../../../api/types";
import {
  useTorqueCampaign,
  useTorqueFrictionSave,
  useTorqueLatestPayloads,
  useTorqueLeaderboard,
  useTorqueRecentEvents,
  useTorqueTestPing,
} from "../../../hooks/useTorqueDashboard";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "../ui/collapsible";
import { LoadingState } from "../ui/loading-state";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "../ui/table";
import { Textarea } from "../ui/textarea";
import { ChevronDown } from "lucide-react";

/** Only if API/proxy returns a partial body (should not happen with /torque proxied). */
const EMPTY_USER_STATS: TorqueUserStats = {
  user_id: "—",
  wallet: "—",
  total_points: 0,
  proof_streak: 0,
  clean_proofs_completed: 0,
  failures_detected: 0,
  runtime_upgrades_verified: 0,
  anchor_verified_count: 0,
  seven_angle_completed_count: 0,
  integrity_campaign_completed: false,
};

const EMPTY_LIVE_DIAGNOSTICS: TorqueLiveDiagnostics = {
  torque_environment: "live",
  resolved_api_host: "—",
  resolved_custom_event_path: "—",
  last_outbound_url_display: null,
  last_request_timestamp: null,
  last_response_timestamp: null,
  last_response_duration_ms: null,
  last_http_status: null,
  last_response_body_preview: null,
  last_torque_event_id: null,
  last_request_id: null,
  last_failure_message: null,
  last_successful_verified_sync: null,
  invalid_host_configuration: false,
  roundtrip_last: null,
};

const frictionLabels = {
  broke: "What broke",
  confusing: "What was confusing",
  improved: "What improved",
  docs_gap: "What Torque docs/API step needs clarification",
} as const;

export function ProofsTorqueRewards() {
  const campaignQ = useTorqueCampaign();
  const lbQ = useTorqueLeaderboard();
  const evQ = useTorqueRecentEvents();
  const payQ = useTorqueLatestPayloads();
  const testPing = useTorqueTestPing();
  const frictionSave = useTorqueFrictionSave();

  const [frictionDraft, setFrictionDraft] = useState<TorqueFrictionEntry[]>([]);
  const [testResultLine, setTestResultLine] = useState<string | null>(null);
  const [testResultMeta, setTestResultMeta] = useState<string | null>(null);

  useEffect(() => {
    const log = campaignQ.data?.friction_log;
    if (log && log.length > 0) {
      setFrictionDraft(log);
    }
  }, [campaignQ.data?.friction_log]);

  if (campaignQ.isLoading) {
    return <LoadingState message="Loading Torque Rewards…" />;
  }

  if (campaignQ.isError) {
    return (
      <div className="text-sm text-destructive">
        {(campaignQ.error as Error).message ?? "Could not load Torque state."}
      </div>
    );
  }

  if (!campaignQ.data) {
    return <LoadingState message="Loading Torque Rewards…" />;
  }

  const c = campaignQ.data;
  const userStats = c.user_stats ?? EMPTY_USER_STATS;
  const diag = c.live_diagnostics ?? EMPTY_LIVE_DIAGNOSTICS;
  const lastOkEv = evQ.data?.find((e) => e.torque_sync_status === "success" && e.verified_live_torque === true);
  const lastFailEv = evQ.data?.find(
    (e) => e.torque_sync_status === "failed" || e.torque_sync_status === "credentials_missing",
  );

  const invalidTorqueHost = diag.invalid_host_configuration || c.ui_label === "Invalid Torque Host Configuration";

  const credsMissing =
    !invalidTorqueHost &&
    (c.ui_label === "Live Torque Credentials Missing" ||
      c.last_error_message === "Live Torque credentials missing. Event was not sent." ||
      String(c.last_error_message ?? "").includes("Live Torque credentials missing"));

  return (
    <div className="space-y-10 max-w-5xl">
      <div>
        <h2 className="text-lg font-semibold tracking-tight">Torque Rewards</h2>
        <p className="text-sm text-muted-foreground mt-1 max-w-2xl leading-relaxed">
          Deterministic AProof proofs flow into live Torque events for governance visibility; leaderboard score only
          moves on conformant integrity progression.
        </p>
      </div>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold">1. Campaign Overview</h3>
        <div className="grid gap-3 sm:grid-cols-2 text-sm">
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Campaign name</div>
            <div className="font-medium">{c.campaign_name}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Torque environment</div>
            <Badge variant="secondary" className="mt-0.5 font-normal">
              live
              {invalidTorqueHost ? " — invalid host" : credsMissing ? " — credentials required" : ""}
            </Badge>
          </div>
          <div className="sm:col-span-2">
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Description</div>
            <p className="text-muted-foreground leading-relaxed">{c.campaign_description}</p>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Live sync headline</div>
            <div className="font-medium">{c.ui_label}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Sync status</div>
            <div className="capitalize">{c.sync_status}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">campaign_id</div>
            <div className="font-mono text-xs break-all">{c.campaign_id ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Custom events sent</div>
            <div className="tabular-nums">{c.total_custom_events_sent}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Rewarded proofs</div>
            <div className="tabular-nums">{c.total_rewarded_proofs}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Points / incentives</div>
            <div className="tabular-nums">{c.total_points_or_incentives}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last successful sync</div>
            <div className="text-xs">{c.last_successful_sync ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last failed sync</div>
            <div className="text-xs text-destructive">{c.last_failed_sync ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last Live Torque event id</div>
            <div className="font-mono text-xs break-all">{lastOkEv?.torque_event_id ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last successful HTTP status</div>
            <div className="tabular-nums">{lastOkEv?.torque_http_status ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last failed HTTP status</div>
            <div className="tabular-nums text-destructive">{lastFailEv?.torque_http_status ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last anchor tx (sync)</div>
            <div className="font-mono text-[10px] break-all">{lastOkEv?.anchor_tx_signature ?? "—"}</div>
          </div>
          <div>
            <div className="text-muted-foreground text-xs uppercase tracking-wide">Last explorer URL (sync)</div>
            <div className="font-mono text-[10px] break-all">{lastOkEv?.anchor_explorer_url ?? "—"}</div>
          </div>
        </div>
        {c.last_error_message ? (
          <p className="text-xs text-destructive border border-destructive/30 rounded-md p-2 bg-destructive/5">
            {c.last_error_message}
          </p>
        ) : null}
        {invalidTorqueHost ? (
          <p className="text-xs text-destructive border border-destructive/30 rounded-md p-2 bg-destructive/5">
            Invalid Torque Host Configuration — use a non-loopback Torque API host in{" "}
            <span className="font-mono">TORQUE_API_BASE_URL</span>.
          </p>
        ) : null}
        {credsMissing ? (
          <p className="text-xs text-destructive border border-destructive/30 rounded-md p-2 bg-destructive/5">
            Live Torque credentials missing. Event was not sent.
          </p>
        ) : null}
        <div className="flex flex-wrap gap-2 pt-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={testPing.isPending}
            onClick={() => {
              setTestResultLine(null);
              setTestResultMeta(null);
              void testPing
                .mutateAsync()
                .then((r) => {
                  setTestResultMeta(
                    JSON.stringify(
                      {
                        http_status: r.http_status ?? null,
                        torque_event_id: r.torque_event_id ?? null,
                        verified_live: r.verified_live ?? false,
                        duration_ms: r.duration_ms ?? null,
                        request_id: r.request_id ?? null,
                        request_started_at: r.request_started_at ?? null,
                        response_completed_at: r.response_completed_at ?? null,
                        response_body_preview: r.response_body_preview ?? null,
                        error_message: r.error_message ?? null,
                      },
                      null,
                      2,
                    ),
                  );
                  if (String(r.error_message ?? "").includes("Invalid Torque Host")) {
                    setTestResultLine("Invalid Torque Host Configuration");
                    return;
                  }
                  if (
                    r.torque_sync_status === "credentials_missing" ||
                    String(r.error_message ?? "").includes("Live Torque credentials missing")
                  ) {
                    setTestResultLine("Live Torque credentials missing. Event was not sent.");
                    return;
                  }
                  if (r.ok === true && r.verified_live === true && r.torque_sync_status === "success") {
                    setTestResultLine("Live Torque Sync");
                    return;
                  }
                  setTestResultLine("Live Torque Sync Failed");
                })
                .catch((e: Error) => {
                  setTestResultMeta(null);
                  setTestResultLine(e.message);
                });
            }}
          >
            {testPing.isPending ? "Sending…" : "Send test event"}
          </Button>
          {testResultLine ? (
            <span
              className={`text-xs self-center ${testResultLine.includes("credentials") || testResultLine.includes("missing") || testResultLine.includes("Invalid Torque Host") ? "text-destructive" : "text-muted-foreground"}`}
            >
              {testResultLine}
            </span>
          ) : null}
        </div>
        {testResultMeta ? (
          <pre className="text-[10px] leading-relaxed p-2 rounded-md bg-muted/50 border border-border overflow-x-auto max-h-40 overflow-y-auto">
            {testResultMeta}
          </pre>
        ) : null}
      </section>

      <Collapsible className="rounded-xl border border-border bg-card">
        <div className="p-4 flex items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">Live Torque Diagnostics</h3>
          <CollapsibleTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="gap-1">
              <ChevronDown className="h-4 w-4" />
              Toggle
            </Button>
          </CollapsibleTrigger>
        </div>
        <CollapsibleContent className="px-4 pb-4">
          <div className="grid gap-2 sm:grid-cols-2 text-xs border-t border-border pt-3">
            <Stat label="Torque environment" value={diag.torque_environment} />
            <Stat label="Resolved API host" value={diag.resolved_api_host || "—"} mono />
            <Stat label="Resolved custom_event path" value={diag.resolved_custom_event_path || "—"} mono />
            <Stat label="Outbound URL (POST)" value={diag.last_outbound_url_display ?? "—"} mono />
            <Stat label="Last HTTP status" value={diag.last_http_status != null ? String(diag.last_http_status) : "—"} />
            <Stat label="Last request timestamp" value={diag.last_request_timestamp ?? "—"} />
            <Stat label="Last response timestamp" value={diag.last_response_timestamp ?? "—"} />
            <Stat
              label="Last response duration (ms)"
              value={diag.last_response_duration_ms != null ? String(diag.last_response_duration_ms) : "—"}
            />
            <Stat label="Last torque_event_id" value={diag.last_torque_event_id ?? "—"} mono />
            <Stat label="Last request_id" value={diag.last_request_id ?? "—"} mono />
            <Stat label="Last failure message" value={diag.last_failure_message ?? "—"} />
            <Stat label="Last successful verified sync" value={diag.last_successful_verified_sync ?? "—"} />
            <Stat
              label="Response body preview"
              value={diag.last_response_body_preview ?? "—"}
              mono
            />
          </div>
          {diag.roundtrip_last ? (
            <div className="mt-3 space-y-1">
              <div className="text-xs font-medium">Last scenario roundtrip</div>
              <pre className="text-[10px] p-2 rounded-md bg-muted/40 overflow-x-auto">
                {JSON.stringify(diag.roundtrip_last, null, 2)}
              </pre>
            </div>
          ) : null}
        </CollapsibleContent>
      </Collapsible>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold">2. Reward Stats</h3>
        <p className="text-xs text-muted-foreground">
          Session totals update only after verified live sync and only when the proof outcome is reward-eligible.
          Session wallet identifier defaults to <span className="font-mono">user_id</span> when no on-chain wallet is
          present.
        </p>
        {!c.user_stats ? (
          <p className="text-xs text-amber-700 dark:text-amber-300 rounded-md border border-amber-500/30 bg-amber-500/5 px-2 py-1.5">
            Session stats were not returned by the API. Confirm Vite proxies <span className="font-mono">/torque</span>{" "}
            and restart the backend. Showing placeholders below.
          </p>
        ) : null}
        <div className="grid gap-2 sm:grid-cols-2 text-sm">
          <Stat label="user_id" value={userStats.user_id} mono />
          <Stat label="wallet" value={userStats.wallet} mono />
          <Stat label="Total points" value={String(userStats.total_points)} />
          <Stat label="Proof streak" value={String(userStats.proof_streak)} />
          <Stat label="Clean proofs completed" value={String(userStats.clean_proofs_completed)} />
          <Stat label="Failures detected" value={String(userStats.failures_detected)} />
          <Stat label="Runtime upgrades verified" value={String(userStats.runtime_upgrades_verified)} />
          <Stat label="Anchor verified count" value={String(userStats.anchor_verified_count)} />
          <Stat label="Seven-angle completed count" value={String(userStats.seven_angle_completed_count)} />
          <Stat
            label="Integrity campaign (all 3 scenarios)"
            value={userStats.integrity_campaign_completed ? "completed" : "in progress"}
          />
        </div>
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-semibold">3. Leaderboard</h3>
          <Badge variant="outline" className="font-normal text-xs">
            {lbQ.data?.source_note ?? "…"}
          </Badge>
        </div>
        <p className="text-xs text-muted-foreground leading-relaxed">
          Leaderboard score reflects verified conformant integrity progression synced through live Torque events.
        </p>
        {lbQ.isLoading ? (
          <LoadingState message="Loading leaderboard…" />
        ) : lbQ.isError ? (
          <p className="text-sm text-destructive">{(lbQ.error as Error).message}</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-12">#</TableHead>
                <TableHead>User</TableHead>
                <TableHead className="text-right">Points</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {(lbQ.data?.rows ?? []).length === 0 ? (
                <TableRow>
                  <TableCell colSpan={3} className="text-muted-foreground text-sm">
                    No leaderboard rows yet. Run a demo scenario to emit Torque events.
                  </TableCell>
                </TableRow>
              ) : (
                lbQ.data!.rows.map((r) => (
                  <TableRow key={`${r.rank}-${r.user_id}`}>
                    <TableCell className="tabular-nums">{r.rank}</TableCell>
                    <TableCell className="font-mono text-xs">{r.user_id}</TableCell>
                    <TableCell className="text-right tabular-nums">{r.total_points}</TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold">4. Recent Torque Events</h3>
        {evQ.isLoading ? (
          <LoadingState message="Loading events…" />
        ) : (
          <div className="overflow-x-auto">
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead>event_name</TableHead>
                  <TableHead>scenario_type</TableHead>
                  <TableHead>proof_status</TableHead>
                  <TableHead>anchor_status</TableHead>
                  <TableHead>points_awarded</TableHead>
                  <TableHead>reward eligible</TableHead>
                  <TableHead>torque_sync_status</TableHead>
                  <TableHead>verified_live</TableHead>
                  <TableHead>http_status</TableHead>
                  <TableHead>anchor_tx</TableHead>
                  <TableHead>explorer_url</TableHead>
                  <TableHead>timestamp</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {(evQ.data ?? []).map((e) => (
                  <TableRow key={e.id}>
                    <TableCell className="font-mono text-[11px] whitespace-nowrap">{e.torque_event_name}</TableCell>
                    <TableCell className="text-xs">{e.scenario_type}</TableCell>
                    <TableCell className="text-xs">{e.proof_status ?? "—"}</TableCell>
                    <TableCell className="text-xs">{e.anchor_status ?? "—"}</TableCell>
                    <TableCell className="text-xs align-top">
                      <div className="tabular-nums">{e.points_awarded}</div>
                      {e.torque_sync_status === "success" &&
                      e.verified_live_torque === true &&
                      e.eligible_for_rewards === false ? (
                        <div className="text-[10px] text-amber-700 dark:text-amber-300 mt-1 max-w-[14rem] leading-snug">
                          No reward granted for violated integrity state.
                        </div>
                      ) : null}
                    </TableCell>
                    <TableCell className="text-xs">
                      {e.eligible_for_rewards === undefined
                        ? "—"
                        : e.eligible_for_rewards
                          ? "yes"
                          : "no"}
                    </TableCell>
                    <TableCell className="text-xs">{e.torque_sync_status}</TableCell>
                    <TableCell className="text-xs">
                      {e.verified_live_torque === true ? "yes" : e.verified_live_torque === false ? "no" : "—"}
                    </TableCell>
                    <TableCell className="tabular-nums text-xs">{e.torque_http_status ?? "—"}</TableCell>
                    <TableCell className="font-mono text-[10px] max-w-[120px] truncate">
                      {e.anchor_tx_signature ?? "—"}
                    </TableCell>
                    <TableCell className="font-mono text-[10px] max-w-[140px] truncate">
                      {e.anchor_explorer_url ?? "—"}
                    </TableCell>
                    <TableCell className="text-[10px] whitespace-nowrap">{e.timestamp}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        )}
        {(evQ.data ?? []).some((e) => e.proof_digest || e.anchor_status) ? (
          <div className="text-xs text-muted-foreground space-y-1 border-t border-border pt-3">
            <div className="font-medium text-foreground">Digest &amp; anchor (latest rows)</div>
            {(evQ.data ?? []).slice(0, 5).map((e) => (
              <div key={`${e.id}-meta`} className="grid sm:grid-cols-2 gap-1 font-mono">
                <span>digest: {e.proof_digest ?? "—"}</span>
                <span>anchor: {e.anchor_status ?? "—"}</span>
              </div>
            ))}
          </div>
        ) : null}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold">5. Torque Payload Viewer</h3>
        <p className="text-xs text-muted-foreground">
          Exact <span className="font-mono">custom_event</span> payload fields sent to Torque (properties mirror). Includes{" "}
          <span className="font-mono">eligible_for_rewards</span> for session diagnostics; Torque ingest{" "}
          <span className="font-mono">data</span> remains the six-field schema (<span className="font-mono">points_awarded</span>{" "}
          is <span className="font-mono">0</span> for non-rewarded governance events).
        </p>
        {payQ.isLoading ? (
          <LoadingState message="Loading payloads…" />
        ) : (
          <div className="space-y-3 max-h-[420px] overflow-y-auto">
            {(payQ.data ?? []).slice(0, 8).map((p, i) => (
              <pre
                key={i}
                className="text-[11px] leading-relaxed p-3 rounded-lg bg-muted/40 border border-border overflow-x-auto"
              >
                {JSON.stringify(p, null, 2)}
              </pre>
            ))}
            {(payQ.data ?? []).length === 0 ? (
              <p className="text-sm text-muted-foreground">No payloads yet.</p>
            ) : null}
          </div>
        )}
      </section>

      <section className="space-y-3 rounded-xl border border-border bg-card p-5">
        <h3 className="text-sm font-semibold">6. Builder Friction Log</h3>
        <p className="text-xs text-muted-foreground">Short notes for the hackathon demo — saved to the API.</p>
        <div className="space-y-3">
          {frictionDraft.map((row, idx) => (
            <div key={row.id} className="space-y-1">
              <div className="text-xs font-medium">{frictionLabels[row.category]}</div>
              <Textarea
                value={row.text}
                onChange={(e) => {
                  const next = [...frictionDraft];
                  next[idx] = { ...row, text: e.target.value };
                  setFrictionDraft(next);
                }}
                rows={2}
                className="text-sm"
              />
            </div>
          ))}
        </div>
        <Button
          type="button"
          size="sm"
          disabled={frictionSave.isPending || frictionDraft.length === 0}
          onClick={() => frictionSave.mutate(frictionDraft)}
        >
          {frictionSave.isPending ? "Saving…" : "Save friction log"}
        </Button>
      </section>
    </div>
  );
}

function Stat({ label, value, mono }: { label: string; value: string; mono?: boolean }) {
  return (
    <div>
      <div className="text-muted-foreground text-xs">{label}</div>
      <div className={`font-medium ${mono ? "font-mono text-xs break-all" : ""}`}>{value}</div>
    </div>
  );
}
