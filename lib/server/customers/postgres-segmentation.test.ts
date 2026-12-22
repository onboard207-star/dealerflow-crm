import { describe, expect, it } from "vitest";

import type { DatabaseClient, DatabasePool } from "@/lib/server/database";
import { PostgresMarketingAudienceRepository } from "./postgres-segmentation";

const createdAt = new Date("2026-12-22T12:00:00.000Z");

function poolFor(rows: { audience?: Record<string, unknown>; insertAudience?: Record<string, unknown>; membershipInsertions?: number } = {}): DatabasePool & { calls: string[]; values: readonly unknown[][] } {
  const calls: string[] = [];
  const values: readonly unknown[][] = [];
  let membershipInsertions = rows.membershipInsertions ?? 0;
  const client: DatabaseClient = {
    async query(statement, queryValues) {
      const sql = String(statement);
      calls.push(sql);
      (values as unknown[][]).push([...(queryValues ?? [])]);
      if (sql === "BEGIN" || sql === "COMMIT" || sql.startsWith("SELECT set_config")) return { rows: [] };
      if (sql.startsWith("SELECT audience_id")) return { rows: rows.audience ? [rows.audience] : [] };
      if (sql.startsWith("INSERT INTO customer_marketing_audiences")) return { rows: rows.insertAudience ? [rows.insertAudience] : [] };
      if (sql.startsWith("UPDATE customer_marketing_audiences")) return { rows: rows.audience ? [{ ...rows.audience, active: true, updated_at: createdAt }] : [] };
      if (sql.startsWith("INSERT INTO customer_marketing_audience_members")) {
        membershipInsertions += 1;
        return { rows: membershipInsertions === 1 ? [{ membership_id: "aem_member" }] : [] };
      }
      return { rows: [] };
    },
    release() {},
  };
  return { connect: async () => client, calls, values };
}

function audienceRow(overrides: Record<string, unknown> = {}) {
  return {
    audience_id: "aud_local01", organization_id: "org_demo01", location_id: "loc_main", scope: "location",
    audience_key: "aud_local01", version: 1, rule: { geography: { postalCodes: ["02108"] } }, active: true,
    created_by: "usr_sales", created_at: createdAt, updated_at: createdAt, ...overrides,
  };
}

describe("PostgresMarketingAudienceRepository", () => {
  it("creates an inactive location-scoped audience and is idempotent for an identical definition", async () => {
    const first = poolFor({ insertAudience: audienceRow({ active: false }) });
    const repository = new PostgresMarketingAudienceRepository(first, { userId: "usr_sales01", organizationId: "org_demo01" });
    const created = await repository.createAudience({ audienceId: "aud_local01", locationId: "loc_main", audienceKey: "aud_local01", version: 1, rule: { geography: { postalCodes: ["02108"] } }, active: true }, { actorLocationId: "loc_main" });
    expect(created.active).toBe(false);
    expect(first.calls.some((sql) => sql.includes("active, created_by"))).toBe(true);
    expect(first.values.find((value) => value.length === 8)?.at(-1)).toBe("usr_sales01");

    const replay = poolFor({ audience: audienceRow({ active: false }) });
    const replayed = await new PostgresMarketingAudienceRepository(replay, { userId: "usr_sales01", organizationId: "org_demo01" }).createAudience({ audienceId: "aud_local01", locationId: "loc_main", audienceKey: "aud_local01", version: 1, rule: { geography: { postalCodes: ["02108"] } }, active: true }, { actorLocationId: "loc_main" });
    expect(replayed.audienceId).toBe("aud_local01");
  });

  it("rejects changed-payload reuse and organization-wide activation without capability or consent", async () => {
    const repository = new PostgresMarketingAudienceRepository(poolFor({ audience: audienceRow() }), { userId: "usr_sales01", organizationId: "org_demo01" });
    await expect(repository.createAudience({ audienceId: "aud_local01", locationId: "loc_main", audienceKey: "aud_local01", version: 1, rule: { lifecycle: ["sold"] }, active: true }, { actorLocationId: "loc_main" })).rejects.toThrow("different definition");
    const organizationScoped = new PostgresMarketingAudienceRepository(poolFor({ audience: audienceRow({ location_id: null, scope: "organization" }) }), { userId: "usr_sales01", organizationId: "org_demo01" });
    await expect(organizationScoped.activateAudience("aud_local01", { organizationId: "org_demo01", capabilities: [], consentValidated: false })).rejects.toThrow("capability");
  });

  it("projects consented members once and skips revoked consent", async () => {
    const pool = poolFor({ audience: audienceRow() });
    const repository = new PostgresMarketingAudienceRepository(pool, { userId: "usr_sales01", organizationId: "org_demo01" });
    const customer = { geography: { organizationId: "org_demo01", customerId: "cus_one", locationId: "loc_main", postalCode: "02108", countryCode: "US" }, lifecycle: "engaged", consent: { organizationId: "org_demo01", customerId: "cus_one", locationId: "loc_main", purpose: "marketing" as const, granted: true } };
    expect(await repository.projectMembers("aud_local01", [customer, { ...customer, consent: { ...customer.consent, customerId: "cus_two", granted: false }, geography: { ...customer.geography, customerId: "cus_two" } }], { organizationId: "org_demo01", actorLocationId: "loc_main", capabilities: [], consentValidated: true })).toEqual({ inserted: 1, skipped: 0 });
  });
});
