import { rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { redact, readVitestReport, summarizeVitestReport, validateVitestReport, writeRuntimeEvidence } from "./postgres-runtime-report.mjs";

const expected = {
  host: "127.0.0.1",
  database: "dealerflow_test",
  tests: 5,
  names: [
    "serializes concurrent claims, rejects stale completion, recovers an expired lease and fences the new owner",
    "classifies post-dispatch lease expiry as unknown and requires authorized reconciliation",
    "prevents duplicate event creation and supports authorized dead-letter replay",
    "suppresses the first downstream acknowledgement and prevents duplicate effects with a stable key",
    "preserves immutable attempt history across retry and delivery transitions",
  ],
};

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

if (result.stdout) process.stdout.write(redact(result.stdout));
if (result.stderr) process.stderr.write(redact(result.stderr));

let reportSummary;
let rawReportSummary;
let reportError;
try {
  const report = readVitestReport(reportPath);
  rawReportSummary = summarizeVitestReport(report);
  reportSummary = validateVitestReport(report, {
    suite: "outbox acceptance",
    expectedTests: expected.tests,
    expectedNames: expected.names,
  });
} catch (error) {
  reportError = redact(error instanceof Error ? error.message : String(error));
} finally {
  rmSync(reportPath, { force: true });
}

const summary = {
  status: result.status === 0 && !reportError ? "PASS" : "FAIL",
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
  mandatoryScenarioCount: expected.tests,
  expectedScenarioNames: expected.names,
  executedScenarioNames: reportSummary?.scenarioNames ?? rawReportSummary?.scenarioNames ?? [],
  scenarioResults: reportSummary?.scenarioResults ?? rawReportSummary?.scenarioResults ?? [],
  mandatoryScenariosVerified: Boolean(reportSummary && reportSummary.totalTests === expected.tests && reportSummary.passedTests === expected.tests && reportSummary.failedTests === 0 && reportSummary.skippedTests === 0 && reportSummary.scenarioResults?.length === expected.tests),
  totalTests: reportSummary?.totalTests ?? rawReportSummary?.totalTests ?? 0,
  passedTests: reportSummary?.passedTests ?? rawReportSummary?.passedTests ?? 0,
  failedTests: reportSummary?.failedTests ?? rawReportSummary?.failedTests ?? 0,
  skippedTests: reportSummary?.skippedTests ?? rawReportSummary?.skippedTests ?? 0,
  reportError: reportError ?? null,
  boundedTimeouts: true,
  disposableTarget: true,
  downstreamExactlyOnceScope: "synthetic receiver idempotency contract only",
};
writeRuntimeEvidence(evidencePath, summary);
console.log(JSON.stringify(summary));

if (summary.status !== "PASS") process.exitCode = 1;
