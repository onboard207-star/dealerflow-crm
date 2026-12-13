import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const read = (path: string) => readFileSync(path, "utf8");

describe("Batch 09B transaction foundation acceptance", () => {
  it("keeps rollback failure and uncertain commit handling fail-closed", () => {
    const source = read("lib/server/database/tenant-transaction.ts");
    expect(source).toContain("await client.query(\"ROLLBACK\")");
    expect(source).toContain("client.release");
    expect(source).toMatch(/COMMIT[\s\S]*catch/);
    expect(source).toMatch(/uncertain|ambiguous|unknown/i);
  });

  it("uses deterministic transaction locks and database row locks for aggregates", () => {
    const providers = [
      "lib/server/customers/postgres-customer-profile.ts",
      "lib/server/vehicles/postgres-inventory-lifecycle.ts",
      "lib/server/launch/postgres-import-batches.ts",
    ].map(read).join("\n");
    expect(providers).toContain("pg_advisory");
    expect(providers).toContain("FOR UPDATE");
  });

  it("keeps transactional email ownership fenced and replay-safe", () => {
    const worker = read("lib/server/email/transactional-email-worker.ts");
    expect(worker).toContain("FOR UPDATE SKIP LOCKED");
    expect(worker).toMatch(/attempt_count|dead|failed/);
    expect(worker).toContain("client.release");
  });

  it("retains the disposable PostgreSQL 16/18 acceptance gates", () => {
    const workflow = read(".github/workflows/postgres-integration.yml");
    expect(workflow).toContain('pg: "16"');
    expect(workflow).toContain('pg: "18"');
    expect(workflow).toContain("127.0.0.1");
    expect(workflow).toContain("diagnostic-failures.txt");
    expect(workflow).toContain("Preserve failure status");
  });

  it("keeps dependency and live-provider tests out of ordinary discovery", () => {
    const config = read("vitest.config.mts");
    expect(config).toContain("configDefaults.exclude");
    expect(config).toContain("batch09b-provider-runtime.test.ts");
    expect(config).not.toMatch(/exclude:\s*\[\s*\"\*\*\/batch09b-provider-runtime\.test\.ts\"\s*\]/);
  });
});
