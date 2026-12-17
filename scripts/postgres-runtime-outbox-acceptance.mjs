import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const expected = { host: "127.0.0.1", database: "dealerflow_test", tests: 5 };

function assertAuthorizedTarget() {
  if (process.env.CI !== "true" || process.env.POSTGRES_RUNTIME_ACCEPTANCE !== "1") {
    throw new Error("outbox acceptance requires authorized CI");
  }
  if (process.env.PGHOST !== expected.host || process.env.PGDATABASE !== expected.database || !process.env.DATABASE_URL?.includes("@127.0.0.1:")) {
    throw new Error("outbox acceptance target rejected");
  }
  if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) {
    throw new Error("outbox acceptance cannot receive privileged credentials");
  }
}

assertAuthorizedTarget();

const vitest = join(process.cwd(), "node_modules/vitest/vitest.mjs");
const reportPath = join(tmpdir(), `dealerflow-outbox-vitest-${process.pid}.json`);
const evidencePath = join(process.cwd(), "outbox-runtime.json");
rmSync(reportPath, { force: true });

const result = spawnSync(process.execPath, [
  vitest,
  "run",
  "--config",
  "vitest.postgres-outbox.config.mts",
  "--reporter=json",
  "--outputFile",
  reportPath,
], { encoding: "utf8", env: process.env, timeout: 50000 });

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

let report = {};
if (existsSync(reportPath)) {
  try { report = JSON.parse(readFileSync(reportPath, "utf8")); } catch { /* process status remains authoritative */ }
  rmSync(reportPath, { force: true });
}

const summary = {
  status: result.status === 0 && report.numTotalTests === expected.tests && report.numPassedTests === expected.tests && report.numFailedTests === 0 && report.numPendingTests === 0 ? "PASS" : "FAIL",
  livePostgres: true,
  actualWorkerInterfaces: true,
  actualRestrictedApplicationRole: true,
  scenarios: [
    "independent workers claim exclusively, stale completion is rejected, expired leases are reclaimed and lease tokens fence ownership",
    "post-dispatch lease expiry becomes unknown and only an authorized tenant-scoped reconciliation resolves it",
    "duplicate event creation is suppressed and dead-letter replay requires an authorized capability",
    "interrupted downstream acknowledgement is reconciled without a duplicate synthetic effect and changed payload reuse is rejected",
    "delivery-attempt history remains append-only across retry and delivery transitions",
  ],
  expectedTests: expected.tests,
  totalTests: report.numTotalTests ?? 0,
  passedTests: report.numPassedTests ?? 0,
  failedTests: report.numFailedTests ?? 0,
  skippedTests: report.numPendingTests ?? 0,
  boundedTimeouts: true,
  disposableTarget: true,
  downstreamExactlyOnceScope: "synthetic receiver idempotency contract only",
};
writeFileSync(evidencePath, `${JSON.stringify(summary)}\n`, "utf8");
console.log(JSON.stringify(summary));

if (summary.status !== "PASS") process.exitCode = 1;
