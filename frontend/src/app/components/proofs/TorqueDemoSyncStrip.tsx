import { useTorqueCampaign, useTorqueRecentEvents } from "../../../hooks/useTorqueDashboard";
import { Badge } from "../ui/badge";

/** Compact Torque status for demo shell: reads backend state after each scenario. */
export function TorqueDemoSyncStrip() {
  const campaignQ = useTorqueCampaign();
  const evQ = useTorqueRecentEvents();

  if (!campaignQ.data) {
    return (
      <div className="text-xs text-muted-foreground border border-border/70 rounded-md px-3 py-2 bg-muted/15">
        Torque: loading campaign state…
      </div>
    );
  }

  const c = campaignQ.data;
  const last = evQ.data?.[0];

  return (
    <div className="text-xs border border-border/70 rounded-md px-3 py-2.5 bg-muted/15 space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-medium text-foreground">Torque</span>
        <Badge variant="secondary" className="font-normal text-[10px]">
          {c.ui_label ?? "Torque"}
        </Badge>
        {last ? (
          <span className="text-muted-foreground">
            Last: <span className="font-mono text-foreground">{last.torque_event_name}</span>
            <span className="mx-1">·</span>
            sync <span className="text-foreground">{last.torque_sync_status}</span>
            <span className="mx-1">·</span>
            {last.torque_sync_status === "success" &&
            last.verified_live_torque === true &&
            last.eligible_for_rewards === false ? (
              <span className="text-amber-700 dark:text-amber-300">No reward granted for violated integrity state</span>
            ) : (
              <span className="tabular-nums">+{last.points_awarded} pts</span>
            )}
          </span>
        ) : (
          <span className="text-muted-foreground">No Torque events yet — run a demo scenario.</span>
        )}
      </div>
      {c.ui_label === "Invalid Torque Host Configuration" || c.live_diagnostics?.invalid_host_configuration ? (
        <div className="text-destructive">Invalid Torque Host Configuration — loopback and mock hosts cannot be used as live Torque.</div>
      ) : null}
      {c.last_error_message?.includes("Live Torque credentials missing") ? (
        <div className="text-destructive">Live Torque credentials missing. Event was not sent.</div>
      ) : null}
    </div>
  );
}
