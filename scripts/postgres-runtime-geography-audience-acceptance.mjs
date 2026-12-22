import { rmSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { redact, readVitestReport, summarizeVitestReport, validateVitestReport, writeRuntimeEvidence } from "./postgres-runtime-report.mjs";

const expectedTests = 9;
const vitest = join(process.cwd(), "node_modules/vitest/vitest.mjs");
const reportPath = join(tmpdir(), `dealerflow-geography-vitest-${process.pid}.json`);
const evidencePath = join(process.cwd(), "geography-audience-runtime.json");
const names = [
  "verifies migration 0077 structures, indexes and tenant RLS policies",
  "rejects cross-tenant audience reads under the restricted application role",
  "creates and activates a location-scoped audience only within the actor location",
  "requires the explicit capability for organization-wide audiences",
  "rejects a creator membership from another organization",
  "requires validated marketing consent before activation",
  "projects one membership for repeated eligible input and prevents duplicates",
  "rolls back an audience and preserves cleanup after a failed transaction",
  "enforces ZIP and country constraints while preserving valid geography",
];

if (process.env.CI !== "true" || process.env.POSTGRES_GEOGRAPHY_ACCEPTANCE !== "1") throw new Error("geography/audience acceptance requires authorized CI");
if (process.env.PGHOST !== "127.0.0.1" || process.env.PGDATABASE !== "dealerflow_test" || !process.env.DATABASE_URL?.includes("@127.0.0.1:")) throw new Error("geography/audience acceptance target rejected");
if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) throw new Error("geography/audience acceptance cannot receive privileged credentials");

rmSync(reportPath, { force: true });
const result = spawnSync(process.execPath, [vitest, "run", "--config", "vitest.postgres-geography.config.mts", "--reporter=default", "--reporter=json", "--outputFile", reportPath], { encoding: "utf8", env: process.env, timeout: 60000 });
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

let summary;
let reportError;
try {
  const report = readVitestReport(reportPath);
  summary = validateVitestReport(report, { suite: "geography/audience acceptance", expectedTests, expectedNames: names });
} catch (error) {
  reportError = redact(error instanceof Error ? error.message : String(error));
} finally {
  rmSync(reportPath, { force: true });
}

const raw = summary ?? { ...summarizeVitestReport({ testResults: [] }), scenarioNames: [], scenarioResults: [] };
const evidence = {
  status: result.status === 0
    && !result.signal
    && !spawnError
    && !subprocess.stderrContainsUnhandledError
    && !reportError
    ? "PASS"
    : "FAIL",
  livePostgres: true,
  actualRestrictedApplicationRole: true,
  expectedTests,
  mandatoryScenarioCount: expectedTests,
  expectedScenarioNames: names,
  executedScenarioNames: raw.scenarioNames ?? [],
  scenarioResults: raw.scenarioResults ?? [],
  mandatoryScenariosVerified: Boolean(summary && summary.totalTests === expectedTests && summary.passedTests === expectedTests && summary.failedTests === 0 && summary.skippedTests === 0 && summary.scenarioResults?.length === expectedTests),
  totalTests: raw.totalTests ?? 0,
  passedTests: raw.passedTests ?? 0,
  failedTests: raw.failedTests ?? 0,
  skippedTests: raw.skippedTests ?? 0,
  reportError: reportError ?? null,
  subprocess,
  boundedTimeouts: true,
  disposableTarget: true,
};
writeRuntimeEvidence(evidencePath, evidence);
console.log(JSON.stringify(evidence));
if (evidence.status !== "PASS" || !evidence.mandatoryScenariosVerified) process.exitCode = 1;
