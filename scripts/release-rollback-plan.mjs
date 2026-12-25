import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";

const id = /^[A-Za-z0-9][A-Za-z0-9_-]{0,95}$/;
const commit = /^[a-f0-9]{40}$/;
const minute = 60_000;
const allowed = new Set(["elevated_5xx", "readiness_failed"]);

export function rollbackDecision(input, now = Date.now()) {
  const hold = reason => ({ action: "hold", reason });
  if (input?.environment !== "staging" && input?.environment !== "mock") return hold("staging_or_mock_only");
  if (!Number.isFinite(now) || !id.test(input.currentId ?? "") ||
      !id.test(input.previous?.id ?? "") || input.currentId === input.previous.id ||
      !commit.test(input.currentCommit ?? "") || !commit.test(input.previous?.commit ?? "") ||
      input.currentCommit === input.previous.commit) return hold("missing_distinct_deployments");
  if (input.previous.knownGood !== true || input.schemaBackwardCompatible !== true) return hold("compatibility_or_prior_health_unverified");
  if (input.rollbackInProgress !== false) return hold("rollback_in_progress_or_unknown");
  if (!Array.isArray(input.windows) || input.windows.length !== 2) return hold("two_windows_required");
  const [first, second] = input.windows;
  if (![first, second].every(w =>
    w?.deploymentId === input.currentId && Number.isFinite(w.startMs) &&
    Number.isFinite(w.endMs) && w.endMs <= now && w.endMs - w.startMs >= minute &&
    w.endMs - w.startMs <= 15 * minute && now - w.endMs <= 30 * minute &&
    Number.isSafeInteger(w.samples) && w.samples >= 20 && allowed.has(w.signal) &&
    (w.signal === "elevated_5xx"
      ? Number.isSafeInteger(w.errors5xx) && w.errors5xx <= w.samples && w.errors5xx / w.samples >= 0.1
      : w.readinessFailed === true))) return hold("insufficient_failed_observations");
  if (first.endMs > second.startMs || second.startMs - first.endMs > 10 * minute ||
      now - second.endMs > 5 * minute || first.signal !== second.signal) return hold("nonconsecutive_or_inconsistent_windows");
  return { action: "rollback_eligible", from: input.currentId, to: input.previous.id, toCommit: input.previous.commit, signal: second.signal };
}

// Adapter contract: staging-only rollbackIfCurrent must compare-and-swap the
// active deploy, reject duplicate idempotency keys, and return false if stale.
export async function rehearseRollback(input, adapter, now = Date.now()) {
  const plan = rollbackDecision(input, now);
  if (plan.action !== "rollback_eligible") return plan;
  if (adapter.environment !== input.environment) return { action: "hold", reason: "adapter_environment_mismatch" };
  const active = await adapter.readCurrent();
  if (active?.id !== plan.from || active.commit !== input.currentCommit) {
    return { action: "hold", reason: "active_release_changed" };
  }
  const moved = await adapter.rollbackIfCurrent({
    expected: active, prior: { id: plan.to, commit: plan.toCommit },
    idempotencyKey: "omino-rollback-" + plan.from + "-" + plan.to,
  });
  if (!moved) return { action: "hold", reason: "stale_or_duplicate" };
  const verified = await adapter.verify({ id: plan.to, commit: plan.toCommit });
  return { ...plan, action: verified ? "rolled_back_and_verified" : "rollback_requested_unverified" };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    if (process.argv.length !== 2) throw new Error("Arguments are not accepted");
    const input = JSON.parse(readFileSync(0, "utf8"));
    console.log(JSON.stringify(rollbackDecision(input), null, 2));
  } catch {
    console.error("Supply a rollback decision fixture as JSON on stdin.");
    process.exitCode = 1;
  }
}
