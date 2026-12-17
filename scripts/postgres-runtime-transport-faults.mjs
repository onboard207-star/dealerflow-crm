import { existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";

const expected = { host: "127.0.0.1", database: "dealerflow_test", tests: 3 };

function assertAuthorizedTarget() {
  if (process.env.CI !== "true" || process.env.POSTGRES_RUNTIME_ACCEPTANCE !== "1") {
    throw new Error("transport fault acceptance requires authorized CI");
  }
  if (process.env.PGHOST !== expected.host || process.env.PGDATABASE !== expected.database || !process.env.DATABASE_URL?.includes("@127.0.0.1:")) {
    throw new Error("transport fault acceptance target rejected");
  }
  if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) {
    throw new Error("transport fault acceptance cannot receive privileged credentials");
  }
}

assertAuthorizedTarget();

const vitest = join(process.cwd(), "node_modules/vitest/vitest.mjs");
const reportPath = join(tmpdir(), `dealerflow-transport-vitest-${process.pid}.json`);
const evidencePath = join(process.cwd(), "transport-fault-runtime.json");
rmSync(reportPath, { force: true });

const result = spawnSync(process.execPath, [
  vitest,
  "run",
  "--config",
  "vitest.postgres-transport.config.mts",
  "--reporter=json",
  "--outputFile",
  reportPath,
], { encoding: "utf8", env: process.env, timeout: 40000 });

if (result.stdout) process.stdout.write(result.stdout);
if (result.stderr) process.stderr.write(result.stderr);

let report = {};
if (existsSync(reportPath)) {
  try { report = JSON.parse(readFileSync(reportPath, "utf8")); } catch { /* process status remains authoritative */ }
  rmSync(reportPath, { force: true });
}

const completeReport = [report.numTotalTests, report.numPassedTests, report.numFailedTests, report.numPendingTests]
  .every((value) => Number.isInteger(value));
const summary = {
  status: result.status === 0 && completeReport && report.numTotalTests === expected.tests && report.numPassedTests === expected.tests && report.numFailedTests === 0 && report.numPendingTests === 0 ? "PASS" : "FAIL",
  livePostgres: true,
  actualApplicationService: true,
  actualProviderTransaction: true,
  scenarios: [
    "connection interruption before COMMIT rolls back lead, customer, task, appointment, audit and receipt writes",
    "suppressed COMMIT acknowledgement is classified as TransactionCommitUnknownError and reconciled on a fresh connection",
    "same-key replay, changed-payload conflict and unauthorized/cross-tenant reconciliation are enforced",
  ],
  expectedTests: expected.tests,
  totalTests: report.numTotalTests ?? 0,
  passedTests: report.numPassedTests ?? 0,
  failedTests: report.numFailedTests ?? 0,
  skippedTests: report.numPendingTests ?? 0,
  boundedTimeouts: true,
  disposableTarget: true,
};
writeFileSync(evidencePath, `${JSON.stringify(summary)}\n`, "utf8");
console.log(JSON.stringify(summary));

if (summary.status !== "PASS") process.exitCode = 1;
