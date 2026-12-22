import { existsSync, readFileSync, writeFileSync } from "node:fs";

const sensitiveField = /(?:password|passphrase|secret|token|api[_-]?key|connectionstring|databaseurl|pg(?:bootstrap|migration|app)?_?password)/i;

export function redact(value) {
  let text;
  if (typeof value === "string") text = value;
  else {
    try {
      text = JSON.stringify(value) ?? String(value ?? "");
    } catch {
      text = String(value ?? "");
    }
  }
  return redactSerializedClientObjects(text)
    .replace(/(postgres(?:ql)?:\/\/[^\s/@:]+:)[^\s/@]+@/gi, "$1[REDACTED]@")
    .replace(/\b(PGPASSWORD|PGBOOTSTRAP_PASSWORD|PGMIGRATION_PASSWORD|PGAPP_PASSWORD)=([^\s"']+)/gi, "$1=[REDACTED]")
    .replace(new RegExp(`((?:["']?${sensitiveField.source}["']?\\s*[:=]\\s*)(['"]))(?:\\\\.|(?!\\2)[^\\\\\\r\\n])*\\2`, "gi"), "$1[REDACTED]$2")
    .replace(new RegExp(`((?:["']?${sensitiveField.source}["']?\\s*[:=]\\s*))[^,\\s}\\]]+`, "gi"), "$1[REDACTED]");
}

function redactSerializedClientObjects(text) {
  const objectField = /(?:["']?(?:client|connection|connectionParameters)["']?\s*[:=]\s*(?:(?:Client|Connection|ConnectionParameters)\s*)?|(?:Client|Connection|ConnectionParameters)\s*)\{/gi;
  let output = "";
  let cursor = 0;
  let match;
  while ((match = objectField.exec(text)) !== null) {
    const openingBrace = match.index + match[0].lastIndexOf("{");
    const closingBrace = findMatchingBrace(text, openingBrace);
    if (closingBrace < 0) continue;
    const prefix = match[0].slice(0, match[0].lastIndexOf("{"));
    if (!/(?:client|connection|connectionParameters|Client|Connection|ConnectionParameters)/i.test(prefix)) continue;
    output += text.slice(cursor, match.index) + "[REDACTED_POSTGRES_CLIENT]";
    cursor = closingBrace + 1;
    objectField.lastIndex = cursor;
  }
  return output + text.slice(cursor);
}

function findMatchingBrace(text, openingBrace) {
  let depth = 0;
  let quote;
  let escaped = false;
  for (let index = openingBrace; index < text.length; index += 1) {
    const character = text[index];
    if (quote) {
      if (escaped) escaped = false;
      else if (character === "\\") escaped = true;
      else if (character === quote) quote = undefined;
      continue;
    }
    if (character === "'" || character === '"' || character === "`") {
      quote = character;
      continue;
    }
    if (character === "{") depth += 1;
    if (character === "}" && --depth === 0) return index;
  }
  return -1;
}

export function readVitestReport(reportPath) {
  if (!existsSync(reportPath)) throw new Error(`Vitest report missing: ${reportPath}`);
  let report;
  try {
    report = JSON.parse(readFileSync(reportPath, "utf8"));
  } catch (error) {
    throw new Error(`Vitest report is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  if (!report || typeof report !== "object") throw new Error("Vitest report must be a JSON object.");
  return report;
}

export function summarizeVitestReport(report) {
  const assertionResults = Array.isArray(report?.testResults)
    ? report.testResults.flatMap((file) => Array.isArray(file?.assertionResults) ? file.assertionResults : [])
    : [];
  const scenarioResults = assertionResults.map((assertion) => ({
    title: typeof assertion.title === "string" ? assertion.title : null,
    fullName: typeof assertion.fullName === "string" ? assertion.fullName : null,
    status: typeof assertion.status === "string" ? assertion.status : null,
    duration: Number.isFinite(assertion.duration) ? assertion.duration : null,
    failureMessages: Array.isArray(assertion.failureMessages)
      ? assertion.failureMessages.filter((message) => typeof message === "string").map((message) => redact(message)).slice(0, 3)
      : [],
  }));
  const todoTests = Number.isInteger(report?.numTodoTests) ? report.numTodoTests : 0;
  const skippedTests = Number.isInteger(report?.numSkippedTests) ? report.numSkippedTests : 0;
  return {
    totalTests: Number.isInteger(report?.numTotalTests) ? report.numTotalTests : 0,
    passedTests: Number.isInteger(report?.numPassedTests) ? report.numPassedTests : 0,
    failedTests: Number.isInteger(report?.numFailedTests) ? report.numFailedTests : 0,
    skippedTests: (Number.isInteger(report?.numPendingTests) ? report.numPendingTests : 0) + todoTests + skippedTests,
    scenarioNames: scenarioResults.map((assertion) => assertion.title ?? assertion.fullName).filter(Boolean),
    scenarioResults,
  };
}

export function validateVitestReport(report, { suite, expectedTests, expectedNames = [] }) {
  const fields = ["numTotalTests", "numPassedTests", "numFailedTests", "numPendingTests"];
  if (!fields.every((field) => Number.isInteger(report[field]))) {
    throw new Error(`${suite} report is missing integer test counters.`);
  }
  const todoTests = report.numTodoTests ?? 0;
  const skippedTests = report.numSkippedTests ?? 0;
  if (!Number.isInteger(todoTests) || !Number.isInteger(skippedTests)) {
    throw new Error(`${suite} report has malformed skipped/todo counters.`);
  }
  if (report.numTotalTests !== expectedTests
    || report.numPassedTests !== expectedTests
    || report.numFailedTests !== 0
    || report.numPendingTests !== 0
    || todoTests !== 0
    || skippedTests !== 0) {
    throw new Error(`${suite} report is incomplete or contains failed, skipped, or pending tests.`);
  }

  const summary = summarizeVitestReport(report);
  const assertionResults = Array.isArray(report.testResults)
    ? report.testResults.flatMap((file) => Array.isArray(file.assertionResults) ? file.assertionResults : [])
    : null;
  const scenarioResults = summary.scenarioResults;
  if (expectedNames.length > 0 && (!assertionResults || assertionResults.some((assertion) => assertion.status !== "passed"))) {
    throw new Error(`${suite} report is missing an explicit passed status for a mandatory scenario.`);
  }
  if (expectedNames.length > 0) {
    if (!assertionResults || assertionResults.length !== expectedNames.length) {
      throw new Error(`${suite} report is missing mandatory scenario results.`);
    }
    if (new Set(expectedNames).size !== expectedNames.length) {
      throw new Error(`${suite} expected scenario names are not unique.`);
    }
    const actualNames = assertionResults.flatMap((assertion) => [assertion.fullName, assertion.title]).filter(Boolean);
    const missingNames = expectedNames.filter((name) => !actualNames.some((actual) => actual === name || actual.endsWith(` > ${name}`)));
    if (missingNames.length > 0) throw new Error(`${suite} report is missing mandatory scenarios: ${missingNames.join(", ")}`);
    if (new Set(actualNames).size < expectedNames.length) throw new Error(`${suite} report contains duplicate or malformed mandatory scenario names.`);
  }

  return {
    totalTests: summary.totalTests,
    passedTests: summary.passedTests,
    failedTests: summary.failedTests,
    skippedTests: summary.skippedTests,
    scenarioNames: summary.scenarioNames,
    scenarioResults,
  };
}

export function writeRuntimeEvidence(path, evidence) {
  writeFileSync(path, `${JSON.stringify(evidence)}\n`, "utf8");
}
