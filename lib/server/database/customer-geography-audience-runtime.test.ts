import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import type { DatabaseClient, DatabasePool } from "@/lib/server/database";
import { PostgresMarketingAudienceRepository } from "../customers/postgres-segmentation";

const enabled = process.env.CI === "true" && process.env.POSTGRES_GEOGRAPHY_ACCEPTANCE === "1";
if (!enabled) throw new Error("geography/audience acceptance must run only in the authorized disposable CI step");
if (process.env.PGHOST !== "127.0.0.1" || process.env.PGDATABASE !== "dealerflow_test" || !process.env.DATABASE_URL?.includes("@127.0.0.1:")) {
  throw new Error("geography/audience acceptance target rejected");
}
if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) {
  throw new Error("privileged credentials entered geography/audience acceptance");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
const databasePool = pool as unknown as DatabasePool;
const alpha = { userId: "usr_batch09b_alpha", organizationId: "org_batch09b_alpha", locationId: "loc_batch09b_alpha" };
const beta = { userId: "usr_batch09b_beta", organizationId: "org_batch09b_beta", locationId: "loc_batch09b_beta" };
const customers = { alpha: "cus_batch09c_geo_alpha", beta: "cus_batch09c_geo_beta" };
const audienceIds = new Set<string>();

async function inTenant<T>(context: { userId: string; organizationId: string }, operation: (client: DatabaseClient) => Promise<T>): Promise<T> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)", [context.userId, context.organizationId]);
    const result = await operation(client as unknown as DatabaseClient);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function queryRows<T>(client: DatabaseClient, statement: string, values: readonly unknown[] = []): Promise<{ rows: T[] }> {
  return await client.query(statement, values) as { rows: T[] };
}

function repository(context: { userId: string; organizationId: string }): PostgresMarketingAudienceRepository {
  return new PostgresMarketingAudienceRepository(databasePool, context);
}

async function createAudience(context: typeof alpha, audienceId: string, input: Record<string, unknown> = {}) {
  audienceIds.add(audienceId);
  return repository(context).createAudience({
    audienceId,
    locationId: context.locationId,
    audienceKey: audienceId,
    version: 1,
    rule: { geography: { postalCodes: ["02108"] }, ...input },
    active: true,
  }, { actorLocationId: context.locationId });
}

beforeAll(async () => {
  await inTenant(alpha, async (client) => {
    await client.query("DELETE FROM customer_marketing_audience_members WHERE organization_id=$1 AND customer_id=$2", [alpha.organizationId, customers.alpha]);
    await client.query("DELETE FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id LIKE 'aud_batch09c_geo_%'", [alpha.organizationId]);
    await client.query("DELETE FROM customers WHERE organization_id=$1 AND id=$2", [alpha.organizationId, customers.alpha]);
    await client.query("INSERT INTO customers(id,organization_id,location_id,display_name,postal_code,country_code,created_by,updated_by) VALUES($1,$2,$3,'Synthetic Geography Customer','02108','US',$4,$4)", [customers.alpha, alpha.organizationId, alpha.locationId, alpha.userId]);
  });
  await inTenant(beta, async (client) => {
    await client.query("DELETE FROM customer_marketing_audience_members WHERE organization_id=$1 AND customer_id=$2", [beta.organizationId, customers.beta]);
    await client.query("DELETE FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id LIKE 'aud_batch09c_geo_%'", [beta.organizationId]);
    await client.query("DELETE FROM customers WHERE organization_id=$1 AND id=$2", [beta.organizationId, customers.beta]);
    await client.query("INSERT INTO customers(id,organization_id,location_id,display_name,postal_code,country_code,created_by,updated_by) VALUES($1,$2,$3,'Synthetic Geography Customer Beta','02108','US',$4,$4)", [customers.beta, beta.organizationId, beta.locationId, beta.userId]);
  });
});

afterAll(async () => {
  for (const context of [alpha, beta]) {
    await inTenant(context, async (client) => {
      await client.query("DELETE FROM customer_marketing_audience_members WHERE organization_id=$1 AND audience_id LIKE 'aud_batch09c_geo_%'", [context.organizationId]);
      await client.query("DELETE FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id LIKE 'aud_batch09c_geo_%'", [context.organizationId]);
      await client.query("DELETE FROM customers WHERE organization_id=$1 AND id = ANY($2::text[])", [context.organizationId, Object.values(customers)]);
    });
  }
  await pool.end();
});

describe("Batch 09C customer geography and audience acceptance", () => {
  it("verifies migration 0077 structures, indexes and tenant RLS policies", async () => {
    await inTenant(alpha, async (client) => {
      const result = await queryRows<{ audiences: string; members: string; audience_policy: boolean; member_policy: boolean; dedupe_index: boolean }>(client, `
        SELECT to_regclass('public.customer_marketing_audiences') AS audiences,
               to_regclass('public.customer_marketing_audience_members') AS members,
               EXISTS (SELECT 1 FROM pg_policies WHERE policyname='customer_marketing_audiences_current_tenant') AS audience_policy,
               EXISTS (SELECT 1 FROM pg_policies WHERE policyname='customer_marketing_audience_members_current_tenant') AS member_policy,
               EXISTS (SELECT 1 FROM pg_indexes WHERE indexname='customer_marketing_audience_members_org_audience_customer_unique') AS dedupe_index`);
      expect(result.rows[0]).toEqual({ audiences: "customer_marketing_audiences", members: "customer_marketing_audience_members", audience_policy: true, member_policy: true, dedupe_index: true });
    });
  }, 15000);

  it("rejects cross-tenant audience reads under the restricted application role", async () => {
    await createAudience(beta, "aud_batch09c_geo_cross_tenant");
    await inTenant(alpha, async (client) => {
      const result = await queryRows<{ audience_id: string }>(client, "SELECT audience_id FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id=$2", [beta.organizationId, "aud_batch09c_geo_cross_tenant"]);
      expect(result.rows).toHaveLength(0);
    });
  }, 15000);

  it("creates and activates a location-scoped audience only within the actor location", async () => {
    const created = await createAudience(alpha, "aud_batch09c_geo_location_boundary");
    expect(created.active).toBe(false);
    await expect(repository(alpha).activateAudience("aud_batch09c_geo_location_boundary", { organizationId: alpha.organizationId, actorLocationId: "loc_batch09b_alpha_secondary", capabilities: [], consentValidated: true })).rejects.toThrow("actor location scope");
    await expect(repository(alpha).activateAudience("aud_batch09c_geo_location_boundary", { organizationId: alpha.organizationId, actorLocationId: alpha.locationId, capabilities: [], consentValidated: true })).resolves.toMatchObject({ active: true, scope: "location", locationId: alpha.locationId });
  }, 15000);

  it("requires the explicit capability for organization-wide audiences", async () => {
    const actor = repository(alpha);
    await expect(actor.createAudience({ audienceId: "aud_batch09c_geo_org_boundary", scope: "organization", audienceKey: "aud_batch09c_geo_org_boundary", version: 1, rule: {}, active: true }, { actorLocationId: alpha.locationId, capabilities: [] })).rejects.toThrow("Organization-wide");
    const created = await actor.createAudience({ audienceId: "aud_batch09c_geo_org_allowed", scope: "organization", audienceKey: "aud_batch09c_geo_org_allowed", version: 1, rule: {}, active: true }, { capabilities: ["marketing.audience.organization"] });
    audienceIds.add(created.audienceId);
    expect(created.active).toBe(false);
    await expect(actor.activateAudience(created.audienceId, { organizationId: alpha.organizationId, capabilities: ["marketing.audience.organization"], consentValidated: true })).resolves.toMatchObject({ active: true, scope: "organization" });
  }, 15000);

  it("rejects a creator membership from another organization", async () => {
    await expect(inTenant(alpha, async (client) => {
      await client.query("INSERT INTO customer_marketing_audiences(audience_id,organization_id,location_id,scope,audience_key,version,rule,active,created_by) VALUES($1,$2,$3,'location',$4,1,'{}'::jsonb,false,$5)", ["aud_batch09c_geo_creator_boundary", alpha.organizationId, alpha.locationId, "aud_batch09c_geo_creator_boundary", beta.userId]);
    })).rejects.toThrow();
  }, 15000);

  it("requires validated marketing consent before activation", async () => {
    await createAudience(alpha, "aud_batch09c_geo_consent");
    const actor = repository(alpha);
    await expect(actor.activateAudience("aud_batch09c_geo_consent", { organizationId: alpha.organizationId, actorLocationId: alpha.locationId, capabilities: [], consentValidated: false })).rejects.toThrow("consent");
    await expect(actor.activateAudience("aud_batch09c_geo_consent", { organizationId: alpha.organizationId, actorLocationId: alpha.locationId, capabilities: [], consentValidated: true })).resolves.toMatchObject({ active: true });
  }, 15000);

  it("projects one membership for repeated eligible input and prevents duplicates", async () => {
    await createAudience(alpha, "aud_batch09c_geo_dedupe");
    const customer = { geography: { organizationId: alpha.organizationId, customerId: customers.alpha, locationId: alpha.locationId, postalCode: "02108", countryCode: "US" }, lifecycle: "engaged", consent: { organizationId: alpha.organizationId, customerId: customers.alpha, locationId: alpha.locationId, purpose: "marketing" as const, granted: true } };
    const actor = repository(alpha);
    const activation = { organizationId: alpha.organizationId, actorLocationId: alpha.locationId, capabilities: [], consentValidated: true };
    expect(await actor.projectMembers("aud_batch09c_geo_dedupe", [customer], activation)).toEqual({ inserted: 0, skipped: 0 });
    await expect(actor.activateAudience("aud_batch09c_geo_dedupe", activation)).resolves.toMatchObject({ active: true });
    expect(await actor.projectMembers("aud_batch09c_geo_dedupe", [customer], activation)).toEqual({ inserted: 1, skipped: 0 });
    expect(await actor.projectMembers("aud_batch09c_geo_dedupe", [customer], activation)).toEqual({ inserted: 0, skipped: 1 });
    await inTenant(alpha, async (client) => {
      const result = await queryRows<{ count: number }>(client, "SELECT count(*)::int AS count FROM customer_marketing_audience_members WHERE organization_id=$1 AND audience_id=$2 AND customer_id=$3", [alpha.organizationId, "aud_batch09c_geo_dedupe", customers.alpha]);
      expect(result.rows[0]?.count).toBe(1);
    });
  }, 15000);

  it("rolls back an audience and preserves cleanup after a failed transaction", async () => {
    await expect(inTenant(alpha, async (client) => {
      await client.query("INSERT INTO customer_marketing_audiences(audience_id,organization_id,location_id,scope,audience_key,version,rule,active,created_by) VALUES($1,$2,$3,'location',$4,1,'{}'::jsonb,false,$5)", ["aud_batch09c_geo_rollback", alpha.organizationId, alpha.locationId, "aud_batch09c_geo_rollback", alpha.userId]);
      throw new Error("synthetic rollback sentinel");
    })).rejects.toThrow("synthetic rollback sentinel");
    await inTenant(alpha, async (client) => {
      const result = await queryRows<{ count: number }>(client, "SELECT count(*)::int AS count FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id=$2", [alpha.organizationId, "aud_batch09c_geo_rollback"]);
      expect(result.rows[0]?.count).toBe(0);
    });
  }, 15000);

  it("enforces ZIP and country constraints while preserving valid geography", async () => {
    await expect(inTenant(alpha, async (client) => {
      await client.query("UPDATE customers SET postal_code='x' WHERE organization_id=$1 AND id=$2", [alpha.organizationId, customers.alpha]);
    })).rejects.toThrow();
    await inTenant(alpha, async (client) => {
      await client.query("UPDATE customers SET postal_code='02108-1234', country_code='US' WHERE organization_id=$1 AND id=$2", [alpha.organizationId, customers.alpha]);
      const result = await queryRows<{ postal_code: string; country_code: string }>(client, "SELECT postal_code,country_code FROM customers WHERE organization_id=$1 AND id=$2", [alpha.organizationId, customers.alpha]);
      expect(result.rows[0]).toEqual({ postal_code: "02108-1234", country_code: "US" });
    });
  }, 15000);
});
