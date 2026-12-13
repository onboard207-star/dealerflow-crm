import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { PostgresCRMDataProvider } from "../data/postgres-crm-provider";

const enabled = process.env.CI === "true" && process.env.POSTGRES_PROVIDER_ACCEPTANCE === "1";
if (!enabled) throw new Error("provider acceptance must run only in the authorized disposable CI step");
if (process.env.PGHOST !== "127.0.0.1" || process.env.PGDATABASE !== "dealerflow_test" || !process.env.DATABASE_URL?.includes("@127.0.0.1:")) {
  throw new Error("provider acceptance target rejected");
}
if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) {
  throw new Error("privileged credentials entered provider acceptance");
}

const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
const provider = new PostgresCRMDataProvider(pool, { userId: "usr_batch09b_alpha", organizationId: "org_batch09b_alpha" });
const context = { actorId: "usr_batch09b_alpha", organizationId: "org_batch09b_alpha", locationId: "loc_batch09b_alpha", correlationId: "req_batch09b_provider" };

afterAll(async () => pool.end());

describe("Batch 09B live application-provider acceptance", () => {
  it("serializes duplicate lead execution through the provider transaction and preserves one durable row/event", async () => {
    const key = "batch09b:provider-duplicate:v1";
    const execute = (suffix: string) => provider.transaction(async (session) => {
      await session.acquireIdempotencyLock({ organizationId: context.organizationId }, key);
      const existing = await session.findLeadByIdempotencyKey({ organizationId: context.organizationId }, key);
      if (existing) return { created: false, id: existing.id };
      const lead = await session.createLead(context, {
        id: `led_batch09b_provider_${suffix}`,
        organizationId: context.organizationId,
        locationId: context.locationId,
        customerId: "cus_batch09b_alpha",
        source: "batch09b-provider",
        stage: "new",
        idempotencyKey: key,
      });
      return { created: true, id: lead.id };
    });
    const results = await Promise.all([execute("a"), execute("b")]);
    expect(results.filter((result) => result.created)).toHaveLength(1);
    const verification = await pool.connect();
    try {
      await verification.query("BEGIN");
      await verification.query("SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)", [context.actorId, context.organizationId]);
      const count = await verification.query<{ count: number }>("SELECT count(*)::int AS count FROM leads WHERE organization_id=$1 AND idempotency_key=$2", [context.organizationId, key]);
      const events = await verification.query<{ count: number }>("SELECT count(*)::int AS count FROM lead_status_events WHERE organization_id=$1 AND idempotency_key=$2", [context.organizationId, `create:${key}`]);
      expect(count.rows[0]?.count).toBe(1);
      expect(events.rows[0]?.count).toBe(1);
      await verification.query("ROLLBACK");
    } finally {
      verification.release();
    }
  }, 15000);
});
