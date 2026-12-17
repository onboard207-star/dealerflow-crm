import pg from "pg";

if (process.env.CI !== "true" || process.env.POSTGRES_RUNTIME_ACCEPTANCE !== "1") throw new Error("transaction foundation acceptance requires authorized CI");
if (process.env.PGHOST !== "127.0.0.1" || process.env.PGDATABASE !== "dealerflow_test" || !process.env.DATABASE_URL?.includes("@127.0.0.1:")) throw new Error("disposable PostgreSQL target rejected");
const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL, max: 4, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
const id = `batch09c_${Date.now()}`;
try {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.organization_id',$1,true)", ["org_batch09b_alpha"]);
    const receipt = await client.query("INSERT INTO transaction_receipts (receipt_id,organization_id,operation_id,operation_type,schema_version,idempotency_key,request_fingerprint,actor_user_id,authorization_provenance,outcome,reconciliation_status) VALUES ($1,$2,$3,'runtime_acceptance',1,$4,$5,$6,$7::jsonb,'unknown','pending') ON CONFLICT (organization_id,idempotency_key,schema_version) DO NOTHING RETURNING receipt_id", [`receipt_${id}`, "org_batch09b_alpha", id, id, "fingerprint:v1", "usr_batch09b_alpha", JSON.stringify({ capability: "transaction.receipt.reconcile" })]);
    if (receipt.rowCount !== 1) throw new Error("receipt atomic insert was not durable");
    const duplicate = await client.query("SELECT count(*)::int AS count FROM transaction_receipts WHERE organization_id=$1 AND idempotency_key=$2", ["org_batch09b_alpha", id]);
    if (duplicate.rows[0].count !== 1) throw new Error("duplicate receipt effect detected");
    await client.query("ROLLBACK");
    console.log(JSON.stringify({
      status: "DIAGNOSTIC_ONLY",
      livePostgres: true,
      diagnosticOnly: true,
      receiptInsertRollbackProbe: true,
      applicationProviderAcceptance: "NOT_RUN",
      outboxIntentAcceptance: "NOT_RUN",
      transportFaultInjection: "NOT_RUN",
    }));
  } finally { client.release(); }
} finally { await pool.end(); }
