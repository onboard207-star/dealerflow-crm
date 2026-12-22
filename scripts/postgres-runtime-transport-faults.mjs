import { rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { redact, readVitestReport, summarizeVitestReport, validateVitestReport, writeRuntimeEvidence } from "./postgres-runtime-report.mjs";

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
  "--reporter=default",
  "--reporter=json",
  "--outputFile",
  reportPath,
], { encoding: "utf8", env: process.env, timeout: 40000 });

if (result.stdout) process.stdout.write(redact(result.stdout));
if (result.stderr) process.stderr.write(redact(result.stderr));

const spawnError = result.error
  ? {
    name: result.error.name ?? "Error",
    message: redact(result.error.message ?? String(result.error)),
    code: result.error.code ?? null,
    errno: result.error.errno ?? null,
    syscall: result.error.syscall ?? null,
  }
  : null;
const subprocess = {
  exitStatus: Number.isInteger(result.status) ? result.status : null,
  signal: result.signal ?? null,
  spawnError,
  timedOut: spawnError?.code === "ETIMEDOUT",
  stderrContainsUnhandledError: /unhandled|uncaught|ERR_UNHANDLED|Unhandled 'error' event/i.test(`${result.stdout ?? ""}\n${result.stderr ?? ""}`),
  stdoutTail: redact(result.stdout ?? "").slice(-4000),
  stderrTail: redact(result.stderr ?? "").slice(-4000),
};

let reportSummary;
let rawReportSummary;
let reportError;
try {
  const report = readVitestReport(reportPath);
  rawReportSummary = summarizeVitestReport(report);
  reportSummary = validateVitestReport(report, {
    suite: "transport fault acceptance",
    expectedTests: expected.tests,
    expectedNames: [
      "distinguishes a confirmed pre-COMMIT rollback from an interrupted connection and confirms no durable lead-intake writes",
      "classifies a suppressed COMMIT acknowledgement as unknown and reconciles the durable lead intake",
      "rejects unauthorized and cross-tenant receipt reconciliation on a restricted connection",
    ],
  });
} catch (error) {
  reportError = redact(error instanceof Error ? error.message : String(error));
} finally {
  rmSync(reportPath, { force: true });
}

const summary = {
  status: result.status === 0
    && !result.signal
    && !spawnError
    && !subprocess.stderrContainsUnhandledError
    && !reportError
    ? "PASS"
    : "FAIL",
  livePostgres: true,
  actualApplicationService: true,
  actualProviderTransaction: true,
  scenarios: [
    "confirmed rollback and pre-COMMIT connection interruption leave lead, customer, task, appointment, audit and receipt writes non-durable",
    "suppressed COMMIT acknowledgement is classified as TransactionCommitUnknownError and reconciled on a fresh connection",
    "same-key replay, changed-payload conflict and unauthorized/cross-tenant reconciliation are enforced",
  ],
  expectedTests: expected.tests,
  totalTests: reportSummary?.totalTests ?? rawReportSummary?.totalTests ?? 0,
  passedTests: reportSummary?.passedTests ?? rawReportSummary?.passedTests ?? 0,
  failedTests: reportSummary?.failedTests ?? rawReportSummary?.failedTests ?? 0,
  skippedTests: reportSummary?.skippedTests ?? rawReportSummary?.skippedTests ?? 0,
  mandatoryScenarioCount: expected.tests,
  expectedScenarioNames: [
    "distinguishes a confirmed pre-COMMIT rollback from an interrupted connection and confirms no durable lead-intake writes",
    "classifies a suppressed COMMIT acknowledgement as unknown and reconciles the durable lead intake",
    "rejects unauthorized and cross-tenant receipt reconciliation on a restricted connection",
  ],
  executedScenarioNames: reportSummary?.scenarioNames ?? rawReportSummary?.scenarioNames ?? [],
  scenarioResults: reportSummary?.scenarioResults ?? rawReportSummary?.scenarioResults ?? [],
  mandatoryScenariosVerified: Boolean(reportSummary && reportSummary.totalTests === expected.tests && reportSummary.passedTests === expected.tests && reportSummary.failedTests === 0 && reportSummary.skippedTests === 0 && reportSummary.scenarioResults?.length === expected.tests),
  reportError: reportError ?? null,
  subprocess,
  boundedTimeouts: true,
  disposableTarget: true,
};
writeRuntimeEvidence(evidencePath, summary);
console.log(JSON.stringify(summary));

if (summary.status !== "PASS") process.exitCode = 1;
