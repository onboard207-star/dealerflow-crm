import pg from "pg";

const { Pool } = pg;
const expected = { host: "127.0.0.1", database: "dealerflow_test" };
const orgs = [
  { id: "org_batch09b_alpha", slug: "batch09b-alpha", name: "Batch 09B Alpha" },
  { id: "org_batch09b_beta", slug: "batch09b-beta", name: "Batch 09B Beta" },
];

function guard() {
  if (process.env.CI !== "true" || process.env.POSTGRES_FIXTURE_AUTHORIZED !== "1") throw new Error("fixture bootstrap requires authorized CI");
  if (process.env.PGHOST !== expected.host || process.env.PGDATABASE !== expected.database) throw new Error("fixture target is not the disposable CI database");
  if (process.env.DATABASE_URL) throw new Error("fixture bootstrap must not inherit DATABASE_URL");
}

function pool() {
  return new Pool({ host: expected.host, port: Number(process.env.PGPORT ?? 5432), database: expected.database, user: process.env.PGBOOTSTRAP_USER, password: process.env.PGBOOTSTRAP_PASSWORD, max: 1 });
}

async function main() {
  guard();
  const db = pool();
  const cleanup = process.argv.includes("--cleanup");
  const client = await db.connect();
  try {
    await client.query("BEGIN");
    if (cleanup) {
      for (const org of orgs) {
        await client.query("DELETE FROM transaction_outbox_delivery_attempts WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM transaction_outbox WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM transaction_receipts WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM audit_logs WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM lead_status_events WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM leads WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM customers WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM membership_locations WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM membership_roles WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM organization_memberships WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM locations WHERE organization_id=$1", [org.id]);
        await client.query("DELETE FROM organizations WHERE id=$1", [org.id]);
        await client.query("DELETE FROM users WHERE id=$1", [`usr_batch09b_${org.id.endsWith("beta") ? "beta" : "alpha"}`]);
      }
    } else {
      for (const [index, org] of orgs.entries()) {
        const location = `loc_batch09b_${index ? "beta" : "alpha"}`;
        const user = `usr_batch09b_${index ? "beta" : "alpha"}`;
        const membership = `mem_batch09b_${index ? "beta" : "alpha"}`;
        const customer = `cus_batch09b_${index ? "beta" : "alpha"}`;
        const lead = `led_batch09b_${index ? "beta" : "alpha"}`;
        await client.query("INSERT INTO organizations(id,slug,name,vertical) VALUES($1,$2,$3,'automotive') ON CONFLICT (id) DO NOTHING", [org.id, org.slug, org.name]);
        await client.query("INSERT INTO locations(id,organization_id,slug,name,timezone) VALUES($1,$2,$3,$4,'UTC') ON CONFLICT (id) DO NOTHING", [location, org.id, "main", `${org.name} Main`]);
        await client.query("INSERT INTO users(id,email,display_name,email_verified) VALUES($1,$2,$3,true) ON CONFLICT (id) DO NOTHING", [user, `${user}@example.invalid`, `${org.name} User`]);
        await client.query("INSERT INTO organization_memberships(id,organization_id,user_id,status,all_locations) VALUES($1,$2,$3,'active',true) ON CONFLICT (id) DO NOTHING", [membership, org.id, user]);
        await client.query("INSERT INTO customers(id,organization_id,location_id,display_name,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$5) ON CONFLICT (id) DO NOTHING", [customer, org.id, location, `${org.name} Customer`, user]);
        await client.query("INSERT INTO leads(id,organization_id,location_id,customer_id,source,stage,status,idempotency_key,created_by,updated_by) VALUES($1,$2,$3,$4,'batch09b','new','open',$5,$6,$6) ON CONFLICT (id) DO NOTHING", [lead, org.id, location, customer, `batch09b:${org.id}:lead`, user]);
      }
    }
    await client.query("COMMIT");
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally { client.release(); await db.end(); }
}

await main();
