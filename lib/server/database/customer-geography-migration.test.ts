import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = resolve(process.cwd());

describe("customer geography and audience migration 0077", () => {
  it("is a generated forward migration with tenant and consent boundary safeguards", () => {
    const sql = readFileSync(resolve(root, "drizzle/0077_customer_geography_audiences.sql"), "utf8");
    expect(sql).toContain("ALTER TABLE \"customer_marketing_audiences\" FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("ALTER TABLE \"customer_marketing_audience_members\" FORCE ROW LEVEL SECURITY");
    expect(sql).toContain("customer_marketing_audiences_location_fk");
    expect(sql).toContain("customer_marketing_audience_members_same_org_customer_fk");
    expect(sql).toContain("customer_marketing_audience_members_org_audience_customer_unique");
    expect(sql).toContain("current_setting('app.organization_id',true)");
    expect(sql).not.toMatch(/\bDROP\s+(TABLE|COLUMN|SCHEMA)\b/i);
    const audienceUniqueIndex = sql.indexOf('CREATE UNIQUE INDEX "customer_marketing_audiences_org_id_unique"');
    const dependentAudienceForeignKey = sql.indexOf('customer_marketing_audience_members_same_org_audience_fk');
    expect(audienceUniqueIndex).toBeGreaterThanOrEqual(0);
    expect(dependentAudienceForeignKey).toBeGreaterThan(audienceUniqueIndex);
  });

  it("continues from the valid 0076 snapshot without fabricating 0072–0074 metadata", () => {
    const snapshot0075 = JSON.parse(readFileSync(resolve(root, "drizzle/meta/0075_snapshot.json"), "utf8")) as { id: string; prevId: string };
    const snapshot0076 = JSON.parse(readFileSync(resolve(root, "drizzle/meta/0076_snapshot.json"), "utf8")) as { id: string; prevId: string };
    const snapshot0077 = JSON.parse(readFileSync(resolve(root, "drizzle/meta/0077_snapshot.json"), "utf8")) as { id: string; prevId: string; tables: Record<string, { columns: Record<string, { type: string }> }> };
    const journal = JSON.parse(readFileSync(resolve(root, "drizzle/meta/_journal.json"), "utf8")) as { entries: Array<{ idx: number; tag: string }> };
    expect(snapshot0076.prevId).toBe(snapshot0075.id);
    expect(snapshot0077.prevId).toBe(snapshot0076.id);
    expect(snapshot0077.tables["public.transaction_outbox"].columns.lease_token.type).toBe("bigint");
    expect(journal.entries.at(-1)).toMatchObject({ idx: 77, tag: "0077_customer_geography_audiences" });
    expect(readFileSync(resolve(root, "docs/engineering/DRIZZLE_SNAPSHOT_RECONCILIATION_0072_0074.md"), "utf8")).toContain("no corresponding snapshot files");
  });

  it("keeps geography acceptance mandatory and preserves sanitized subprocess diagnostics", () => {
    const runtime = readFileSync(resolve(root, "lib/server/database/customer-geography-audience-runtime.test.ts"), "utf8");
    const wrapper = readFileSync(resolve(root, "scripts/postgres-runtime-geography-audience-acceptance.mjs"), "utf8");
    expect(runtime).toContain('expect(await actor.projectMembers("aud_batch09c_geo_dedupe", [customer], activation)).toEqual({ inserted: 0, skipped: 0 });');
    expect(runtime.indexOf('projectMembers("aud_batch09c_geo_dedupe"')).toBeLessThan(runtime.indexOf('activateAudience("aud_batch09c_geo_dedupe"'));
    expect(wrapper).toContain('"--reporter=default"');
    expect(wrapper).toContain('"--reporter=json"');
    expect(wrapper).toContain("exitStatus: Number.isInteger(result.status)");
    expect(wrapper).toContain("signal: result.signal ?? null");
    expect(wrapper).toContain("spawnError");
    expect(wrapper).toContain("stdoutTail");
    expect(wrapper).toContain("stderrTail");
    expect(wrapper).toContain("scenarioResults");
    expect(wrapper).toContain("&& !subprocess.stderrContainsUnhandledError");
  });
});
