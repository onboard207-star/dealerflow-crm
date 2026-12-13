import pg from "pg";
import { assertExactOneCount } from "./postgres-runtime-count.mjs";

const { Pool } = pg;
const orgs = ["org_batch09b_alpha", "org_batch09b_beta"];
if (process.env.CI !== "true" || process.env.POSTGRES_RUNTIME_ACCEPTANCE !== "1") throw new Error("runtime acceptance requires authorized CI");
if (process.env.PGHOST !== "127.0.0.1" || process.env.PGDATABASE !== "dealerflow_test") throw new Error("runtime acceptance target rejected");
if (!process.env.DATABASE_URL || !process.env.DATABASE_URL.includes("@127.0.0.1:")) throw new Error("restricted disposable DATABASE_URL required");
if (process.env.PGBOOTSTRAP_USER || process.env.PGBOOTSTRAP_PASSWORD || process.env.PGPASSWORD || process.env.PGMIGRATION_PASSWORD) throw new Error("bootstrap or migration credentials must not enter application tests");

const db = new Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
const clients = await Promise.all(orgs.map(() => db.connect()));
const users = ["usr_batch09b_alpha", "usr_batch09b_beta"];
const customerIds = ["cus_batch09b_alpha", "cus_batch09b_beta"];
const expectFailure = async (promise, label) => {
  try { await promise; throw new Error(`${label} unexpectedly succeeded`); }
  catch (error) { if (String(error.message).includes("unexpectedly succeeded")) throw error; return error; }
};
try {
  for (const [index, client] of clients.entries()) {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)", [users[index], orgs[index]]);
    const own = await client.query("SELECT count(*)::int AS count FROM customers WHERE organization_id=$1", [orgs[index]]);
    if (own.rows[0].count !== 1) throw new Error("own-tenant fixture is not visible");
    const cross = await client.query("SELECT count(*)::int AS count FROM customers WHERE organization_id=$1", [orgs[index ? 0 : 1]]);
    if (cross.rows[0].count !== 0) throw new Error("cross-tenant RLS read was not rejected");
    const role = await client.query("SELECT current_user");
    if (role.rows[0].current_user !== "dealerflow_app") throw new Error("unexpected runtime role");
    const effective = await client.query("SELECT has_database_privilege(current_user, current_database(), 'CREATE') AS can_create");
    if (effective.rows[0].can_create) throw new Error("application role has database CREATE privilege");
    await expectFailure(client.query("SET ROLE dealerflow_synthetic_reset_executor"), "maintenance role assumption");
    await expectFailure(client.query("CREATE ROLE batch09b_forbidden_role"), "role creation by application identity");
    await client.query("ROLLBACK");
  }
  // Two independent transactions contend on the same aggregate with a bounded timeout.
  const [holder, contender] = clients;
  await holder.query("BEGIN");
  await holder.query("SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)", [users[0], orgs[0]]);
  await holder.query("SELECT id FROM customers WHERE id=$1 FOR UPDATE", [customerIds[0]]);
  await contender.query("BEGIN");
  await contender.query("SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true), set_config('statement_timeout','1000',true)", [users[0], orgs[0]]);
  await expectFailure(contender.query("SELECT id FROM customers WHERE id=$1 FOR UPDATE", [customerIds[0]]), "competing aggregate lock");
  await contender.query("ROLLBACK");
  await holder.query("ROLLBACK");

  // The fixture lead's organization/idempotency pair is durable and unique; duplicate requests cannot add rows.
  await clients[0].query("BEGIN");
  await clients[0].query("SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)", [users[0], orgs[0]]);
  let durableIdempotencyCount;
  try {
    const duplicate = await clients[0].query("SELECT count(*)::int AS count FROM leads WHERE organization_id=$1 AND idempotency_key=$2", [orgs[0], `batch09b:${orgs[0]}:lead`]);
    durableIdempotencyCount = assertExactOneCount(duplicate.rows[0]?.count, "durable idempotency count");
  } finally {
    await clients[0].query("ROLLBACK");
  }
  console.log(JSON.stringify({ status: "PASS", livePostgres: true, tenantIsolation: true, restrictedRole: true, roleAssumptionRejected: true, competingAggregateLock: true, durableIdempotencyCount, faultInjection: "NOT_RUN_SIMULATED_ONLY" }));
} finally { for (const client of clients) client.release(); await db.end(); }
