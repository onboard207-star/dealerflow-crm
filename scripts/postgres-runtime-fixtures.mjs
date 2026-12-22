import pg from "pg";

const { Pool } = pg;
const expected = { host: "127.0.0.1", database: "dealerflow_test" };
const orgs = [
  { id: "org_batch09b_alpha", slug: "batch09b-alpha", name: "Batch 09B Alpha", suffix: "alpha" },
  { id: "org_batch09b_beta", slug: "batch09b-beta", name: "Batch 09B Beta", suffix: "beta" },
  { id: "org_batch09c_runtime", slug: "batch09c-runtime", name: "Batch 09C Runtime", suffix: "runtime" },
];

function guard(cleanup) {
  if (process.env.CI !== "true" || process.env.POSTGRES_FIXTURE_AUTHORIZED !== "1") throw new Error("fixture bootstrap requires authorized CI");
  if (process.env.PGHOST !== expected.host || process.env.PGDATABASE !== expected.database) throw new Error("fixture target is not the disposable CI database");
  if (process.env.DATABASE_URL) throw new Error("fixture bootstrap must not inherit DATABASE_URL");
  if (cleanup && process.env.PGBOOTSTRAP_USER !== "postgres") throw new Error("fixture cleanup requires the disposable bootstrap owner");
}

function pool() {
  return new Pool({
    host: expected.host,
    port: Number(process.env.PGPORT ?? 5432),
    database: expected.database,
    user: process.env.PGBOOTSTRAP_USER,
    password: process.env.PGBOOTSTRAP_PASSWORD,
    max: 1,
    connectionTimeoutMillis: 5000,
    statement_timeout: 10000,
  });
}

async function assertFixtureRow(client, label, query, values, expected) {
  const result = await client.query(query, values);
  const row = result.rows[0];
  if (!row || Object.entries(expected).some(([key, value]) => row[key] !== value)) {
    throw new Error(`Fixture collision or incomplete row: ${label}`);
  }
}

async function main() {
  const cleanup = process.argv.includes("--cleanup");
  guard(cleanup);
  const db = pool();
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    if (cleanup) {
      const fixtureOrganizationIds = orgs.map((org) => org.id);
      const residual = await client.query(
        "SELECT count(*)::int AS count FROM lead_intake_records WHERE NOT (organization_id = ANY($1::text[]))",
        [fixtureOrganizationIds],
      );
      if (Number(residual.rows[0]?.count ?? 0) !== 0) {
        throw new Error("Refusing disposable lead-intake teardown with non-fixture evidence");
      }
      // Lead-intake evidence is intentionally immutable and rejects DELETE. This
      // guarded TRUNCATE is limited to the verified disposable database and the
      // bootstrap owner; it preserves the production trigger and role policy.
      await client.query("TRUNCATE TABLE lead_intake_records");
      for (const org of orgs) {
        await client.query("DELETE FROM customer_marketing_audience_members WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM customer_marketing_audiences WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM transaction_outbox_delivery_attempts WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM transaction_outbox WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM transaction_receipts WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM notifications WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM audit_logs WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM lead_status_events WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM appointment_status_events WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM task_status_events WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM appointments WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM tasks WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM leads WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM customers WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM membership_locations WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM membership_roles WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM organization_memberships WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM locations WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM organizations WHERE id=$1", [org.id]);
        await client.query("DELETE FROM users WHERE id=$1", [`usr_batch09b_${org.suffix}`]);
      }
    } else {
      for (const org of orgs) {
        const location = `loc_batch09b_${org.suffix}`;
        const user = `usr_batch09b_${org.suffix}`;
        const membership = `mem_batch09b_${org.suffix}`;
        const customer = `cus_batch09b_${org.suffix}`;
        const lead = `led_batch09b_${org.suffix}`;
        await client.query("INSERT INTO organizations(id,slug,name,vertical) VALUES($1,$2,$3,'automotive') ON CONFLICT (id) DO NOTHING", [org.id, org.slug, org.name]);
        await client.query("INSERT INTO locations(id,organization_id,slug,name,timezone) VALUES($1,$2,$3,$4,'UTC') ON CONFLICT (id) DO NOTHING", [location, org.id, "main", `${org.name} Main`]);
        if (org.suffix === "alpha") {
          await client.query("INSERT INTO locations(id,organization_id,slug,name,timezone) VALUES($1,$2,$3,$4,'UTC') ON CONFLICT (id) DO NOTHING", ["loc_batch09b_alpha_secondary", org.id, "secondary", `${org.name} Secondary`]);
        }
        await client.query("INSERT INTO users(id,email,display_name,email_verified) VALUES($1,$2,$3,true) ON CONFLICT (id) DO NOTHING", [user, `${user}@example.invalid`, `${org.name} User`]);
        await client.query("INSERT INTO organization_memberships(id,organization_id,user_id,status,all_locations) VALUES($1,$2,$3,'active',true) ON CONFLICT (id) DO NOTHING", [membership, org.id, user]);
        await client.query("INSERT INTO customers(id,organization_id,location_id,display_name,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) ON CONFLICT (id) DO NOTHING", [customer, org.id, location, `${org.name} Customer`, user]);
        await client.query("INSERT INTO leads(id,organization_id,location_id,customer_id,source,stage,status,idempotency_key,created_by,updated_by) VALUES($1,$2,$3,$4,'batch09b','new','open',$5,$6,$6) ON CONFLICT (id) DO NOTHING", [lead, org.id, location, customer, `batch09b:${org.id}:lead`, user]);
        await assertFixtureRow(client, `organization:${org.id}`, "SELECT slug,name,vertical FROM organizations WHERE id=$1", [org.id], { slug: org.slug, name: org.name, vertical: "automotive" });
        await assertFixtureRow(client, `location:${location}`, "SELECT organization_id,slug,timezone FROM locations WHERE id=$1", [location], { organization_id: org.id, slug: "main", timezone: "UTC" });
        if (org.suffix === "alpha") {
          await assertFixtureRow(client, "location:loc_batch09b_alpha_secondary", "SELECT organization_id,slug,timezone FROM locations WHERE id=$1", ["loc_batch09b_alpha_secondary"], { organization_id: org.id, slug: "secondary", timezone: "UTC" });
        }
        await assertFixtureRow(client, `user:${user}`, "SELECT email,display_name,email_verified FROM users WHERE id=$1", [user], { email: `${user}@example.invalid`, display_name: `${org.name} User`, email_verified: true });
        await assertFixtureRow(client, `membership:${membership}`, "SELECT organization_id,user_id,status,all_locations FROM organization_memberships WHERE id=$1", [membership], { organization_id: org.id, user_id: user, status: "active", all_locations: true });
        await assertFixtureRow(client, `customer:${customer}`, "SELECT organization_id,location_id,display_name FROM customers WHERE id=$1", [customer], { organization_id: org.id, location_id: location, display_name: `${org.name} Customer` });
        await assertFixtureRow(client, `lead:${lead}`, "SELECT organization_id,location_id,customer_id,idempotency_key FROM leads WHERE id=$1", [lead], { organization_id: org.id, location_id: location, customer_id: customer, idempotency_key: `batch09b:${org.id}:lead` });
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); await db.end(); }
}

await main();
