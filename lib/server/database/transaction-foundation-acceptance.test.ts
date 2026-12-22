import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createReceipt, reconcileReceipt, ReceiptConflictError, withReceiptTransaction } from "./transaction-receipts";
import { appendOutboxEvent, markOutboxDelivered, markOutboxDispatchStarted, markOutboxRetryable, recoverExpiredOutboxLeases, reconcileUnknownOutbox, replayDeadLetter, runOutboxWorkerCycle, OutboxPayloadConflictError } from "./transaction-outbox";

const db = (responses: unknown[]) => { const query = vi.fn().mockImplementation(async () => ({ rows: responses.shift() ?? [] })); const client = { query, release: vi.fn() }; return { query, connect: vi.fn().mockResolvedValue(client) }; };

describe("transaction foundation offline acceptance", () => {
  it("keeps receipt, outbox and attempt RLS metadata aligned with migration 0075", () => {
    const schema = readFileSync(resolve(process.cwd(), "lib/server/database/schema.ts"), "utf8");
    const migration = readFileSync(resolve(process.cwd(), "drizzle/0075_transaction_outbox_update_rls.sql"), "utf8");
    const snapshot = JSON.parse(readFileSync(resolve(process.cwd(), "drizzle/meta/0075_snapshot.json"), "utf8")) as {
      prevId: string;
      tables: Record<string, { isRLSEnabled?: boolean; policies?: Record<string, unknown> }>;
    };
    expect(schema).toContain('pgPolicy("transaction_receipts_current_tenant_select"');
    expect(schema).toContain('pgPolicy("transaction_outbox_current_tenant_update"');
    expect(schema).toContain('pgPolicy("outbox_attempts_current_tenant_insert"');
    expect(migration).toContain('ALTER TABLE "transaction_receipts" FORCE ROW LEVEL SECURITY;');
    expect(migration).toContain('ALTER TABLE "transaction_outbox_delivery_attempts" FORCE ROW LEVEL SECURITY;');
    expect(snapshot.prevId).toBe("3db4a7d5-7774-416e-9362-8c4387569464");
    for (const table of ["public.transaction_receipts", "public.transaction_outbox", "public.transaction_outbox_delivery_attempts"]) {
      expect(snapshot.tables[table]?.isRLSEnabled).toBe(true);
    }
  });

  it("uses the receipt idempotency constraint for the diagnostic conflict target", () => {
    const script = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-transaction-foundation.mjs"), "utf8");
    expect(script).toContain("ON CONFLICT (organization_id,idempotency_key,schema_version) DO NOTHING");
  });
  it("keeps sold-customer enrollment on the existing delivery transaction and outbox boundary", () => {
    const provider = readFileSync(resolve(process.cwd(), "lib/server/deals/postgres-handoff-provider.ts"), "utf8");
    const service = readFileSync(resolve(process.cwd(), "lib/application/deals/manage-handoff.ts"), "utf8");
    expect(provider).toContain("async enqueueSoldCustomerEnrollment");
    expect(provider).toContain("await createReceipt(this.db");
    expect(provider).toContain("await appendOutboxEvent(this.db");
    expect(provider).toContain("MASTERMIND_SOLD_ENROLLMENT_EVENT");
    expect(service).toContain("await session.enqueueSoldCustomerEnrollment(ctx(request), persisted)");
    expect(service).toContain("existing.delivery.status === \"completed\"");
  });
  it("requires a protocol-level COMMIT witness for suppressed acknowledgements", () => {
    const transport = readFileSync(resolve(process.cwd(), "lib/server/database/batch09c-transport-runtime.test.ts"), "utf8");
    expect(transport).toContain("messageType === \"C\"");
    expect(transport).toContain("serverCommitConfirmed");
    expect(transport).toContain("acknowledgementDelivered: false");
    expect(transport).toContain("stream.destroy();");
    expect(transport).not.toContain('stream.destroy(new Error("synthetic connection interruption before COMMIT"))');
    expect(transport).toContain("node-postgres owns its connection error listener");
    expect(transport).toContain('await withTimeout(commitSettled, "COMMIT query settlement")');
    expect(transport).toContain("clearTimeout(timer);");
  });

  it("retains transport subprocess diagnostics without weakening the exit gate", () => {
    const runner = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-transport-faults.mjs"), "utf8");
    expect(runner).toContain("exitStatus: Number.isInteger(result.status)");
    expect(runner).toContain("signal: result.signal ?? null");
    expect(runner).toContain("spawnError");
    expect(runner).toContain("stderrContainsUnhandledError");
    expect(runner).toContain('"--reporter=default"');
    expect(runner).toContain('"--reporter=json"');
    expect(runner).toContain("stdoutTail");
    expect(runner).toContain("&& !spawnError");
    expect(runner).toContain("&& !subprocess.stderrContainsUnhandledError");
    expect(runner).toContain('if (summary.status !== "PASS") process.exitCode = 1');
  });

  it("records the R44-01 helper grant as a least-privilege additive migration", () => {
    const migration = readFileSync(resolve(process.cwd(), "drizzle/0076_notification_recipient_authorization.sql"), "utf8");
    const snapshot = JSON.parse(readFileSync(resolve(process.cwd(), "drizzle/meta/0076_snapshot.json"), "utf8")) as { prevId: string };
    const journal = JSON.parse(readFileSync(resolve(process.cwd(), "drizzle/meta/_journal.json"), "utf8")) as { entries: Array<{ idx: number; tag: string }> };
    expect(migration).toContain("GRANT EXECUTE ON FUNCTION public.notification_recipient_is_active(text, text, text) TO dealerflow_app;");
    expect(migration).not.toMatch(/GRANT EXECUTE ON FUNCTION[\s\S]*TO PUBLIC/i);
    expect(snapshot.prevId).toBe("078ad7fd-a57e-4736-bf2c-0195b704ac83");
    expect(journal.entries.find((entry) => entry.idx === 76)).toEqual({ idx: 76, version: "7", when: expect.any(Number), tag: "0076_notification_recipient_authorization", breakpoints: true });
    expect(journal.entries.at(-1)).toEqual({ idx: 77, version: "7", when: expect.any(Number), tag: "0077_customer_geography_audiences", breakpoints: true });
  });
  it("uses guarded disposable teardown for immutable lead-intake evidence", () => {
    const fixtures = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-fixtures.mjs"), "utf8");
    expect(fixtures).toContain("TRUNCATE TABLE lead_intake_records");
    expect(fixtures).toContain("fixture cleanup requires the disposable bootstrap owner");
    expect(fixtures).toContain("Refusing disposable lead-intake teardown with non-fixture evidence");
    expect(fixtures).not.toContain("DELETE FROM lead_intake_records");
  });

  it("keeps diagnostic failure from skipping mandatory transport and outbox suites", () => {
    const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/postgres-integration.yml"), "utf8");
    expect(workflow).toMatch(/id: transaction_foundation_diagnostic[\s\S]*?continue-on-error: true/);
    expect(workflow).toMatch(/id: transport_fault_acceptance[\s\S]*?if: always\(\) && steps\.runtime_fixtures\.outcome == 'success' && steps\.grant_application_dml\.outcome == 'success'/);
    expect(workflow).toMatch(/id: outbox_acceptance[\s\S]*?if: always\(\) && steps\.runtime_fixtures\.outcome == 'success' && steps\.grant_application_dml\.outcome == 'success'/);
    expect(workflow).toMatch(/id: geography_audience_acceptance[\s\S]*?if: steps\.runtime_fixtures\.outcome == 'success' && steps\.grant_application_dml\.outcome == 'success'/);
    expect(workflow).toContain("has_function_privilege('dealerflow_app', helper_oid, 'EXECUTE')");
  });

  it("rejects changed-payload idempotency reuse", async () => {
    const executor = db([[], [{ request_fingerprint: "old" }]]);
    await expect(createReceipt(executor as never, { receiptId: "r", organizationId: "o", operationId: "op", operationType: "lead", schemaVersion: 1, idempotencyKey: "k", requestFingerprint: "new", actorUserId: "u", authorizationProvenance: {}, outcome: "committed" })).rejects.toBeInstanceOf(ReceiptConflictError);
  });
  it("requires capability and tenant membership for reconciliation", async () => {
    const executor = db([]);
    await expect(reconcileReceipt(executor as never, { userId: "u", organizationId: "o", locationIds: [], capabilities: [] }, "op", {})).rejects.toThrow("capability");
  });
  it("requires explicit organization-wide capabilities for null-location recovery", async () => {
    const receiptExecutor = db([]);
    await expect(reconcileReceipt(receiptExecutor as never, { userId: "u", organizationId: "o", locationIds: [], capabilities: ["transaction.receipt.reconcile"] }, "op", {})).rejects.toThrow("Organization-wide");
    const replayExecutor = db([]);
    await expect(replayDeadLetter(replayExecutor as never, "e", { organizationId: "o", userId: "u", locationIds: [], capabilities: ["transaction.outbox.replay"] })).rejects.toThrow("Organization-wide");
    const reconcileExecutor = db([]);
    await expect(reconcileUnknownOutbox(reconcileExecutor as never, "e", { organizationId: "o", userId: "u", locationIds: [], capabilities: ["transaction.outbox.reconcile"] }, "delivered", { deliveryConfirmed: true })).rejects.toThrow("Organization-wide");
  });
  it("binds null-location recovery to explicit organization-wide SQL predicates", () => {
    const receipts = readFileSync(resolve(process.cwd(), "lib/server/database/transaction-receipts.ts"), "utf8");
    const outbox = readFileSync(resolve(process.cwd(), "lib/server/database/transaction-outbox.ts"), "utf8");
    expect(receipts).toContain("location_id IS NULL AND $6::boolean");
    expect(outbox).toContain("location_id IS NULL AND $5::boolean");
    expect(outbox).toContain("location_id IS NULL AND $8::boolean");
  });
  it("uses independent claim and completion connections in the worker cycle", async () => {
    const claimClient = { query: vi.fn().mockResolvedValue({ rows: [{ event_id: "evt_cycle", lease_token: "1", attempt_count: 1, payload: { value: 1 } }] }), release: vi.fn() };
    const dispatchStartClient = { query: vi.fn().mockResolvedValue({ rows: [{ event_id: "evt_cycle" }] }), release: vi.fn() };
    const completionClient = { query: vi.fn().mockResolvedValue({ rows: [{ event_id: "evt_cycle", state: "delivered" }] }), release: vi.fn() };
    const pool = { connect: vi.fn().mockResolvedValueOnce(claimClient).mockResolvedValueOnce(dispatchStartClient).mockResolvedValueOnce(completionClient) };
    const result = await runOutboxWorkerCycle(pool, "worker-cycle", 1, 30, { userId: "usr_cycle", organizationId: "org_cycle01" }, async (event) => {
      expect(event.event_id).toBe("evt_cycle");
      return { outcome: "delivered", evidence: { synthetic: true } };
    });
    expect(result).toEqual({ claimed: 1, completed: 1, outcomes: [{ eventId: "evt_cycle", outcome: "delivered" }] });
    expect(pool.connect).toHaveBeenCalledTimes(3);
    expect(claimClient.release).toHaveBeenCalledOnce();
    expect(dispatchStartClient.release).toHaveBeenCalledOnce();
    expect(completionClient.release).toHaveBeenCalledOnce();
    expect(claimClient.query.mock.calls.some((call) => String(call[0]).includes("set_config('app.organization_id'"))).toBe(true);
    expect(completionClient.query.mock.calls.some((call) => String(call[0]).includes("set_config('app.organization_id'"))).toBe(true);
    expect((completionClient.query.mock.calls.find((call) => String(call[0]).includes("state='delivered'"))?.[0] as string)).toContain("state='delivered'");
    expect((dispatchStartClient.query.mock.calls.find((call) => String(call[0]).includes("dispatch_started"))?.[0] as string)).toContain("dispatchStarted");
  });
  it("requires the current lease and database time before recording the dispatch boundary", async () => {
    const executor = db([[{ event_id: "evt_dispatch" }]]);
    await markOutboxDispatchStarted(executor as never, "evt_dispatch", "worker-a", "9007199254740993", "attempt-dispatch");
    const [sql, values] = (executor.query.mock.calls as unknown as Array<[string, readonly unknown[]]>)[0] ?? [];
    expect(sql).toContain("last_error_code='dispatch_started'");
    expect(sql).toContain("lease_until > now()");
    expect(sql).toContain("lease_token=$3::bigint");
    expect(values?.[2]).toBe("9007199254740993");
  });
  it("isolates live outbox acceptance events in a dedicated fixture organization", () => {
    const fixtures = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-fixtures.mjs"), "utf8");
    const outbox = readFileSync(resolve(process.cwd(), "lib/server/database/batch09c-outbox-runtime.test.ts"), "utf8");
    expect(fixtures).toContain('id: "org_batch09c_runtime"');
    expect(outbox).toContain('const organizationId = "org_batch09c_runtime"');
    expect(outbox).toContain("expect(winners[0]?.event_id).toBe(event.eventId)");
  });
  it("rejects stale workers and unauthorized dead-letter replay", async () => {
    const executor = db([[]]);
    await expect(markOutboxDelivered(executor as never, "e", "worker-b", 2, "a")).rejects.toThrow("Stale");
    await expect(replayDeadLetter(executor as never, "e", { organizationId: "o", userId: "u", capabilities: [] })).rejects.toThrow("capability");
  });
  it("distinguishes identical outbox replay from changed-payload collision", async () => {
    const accepted = db([[{ event_id: "evt_1", replayed: true, replay_status: "accepted" }]]);
    const row = await appendOutboxEvent(accepted as never, {
      eventId: "evt_1", organizationId: "org_1", receiptId: "receipt_1", aggregateType: "lead",
      aggregateId: "lead_1", eventType: "lead.created", schemaVersion: 1, idempotencyKey: "key_1", payload: { value: 1 },
    });
    expect(row).toMatchObject({ replayed: true, replay_status: "accepted" });
    expect((accepted.query.mock.calls[0]?.[0] as string)).toContain("replay_status");

    const conflict = db([[{ replay_status: "conflict" }]]);
    await expect(appendOutboxEvent(conflict as never, {
      eventId: "evt_1", organizationId: "org_1", receiptId: "receipt_1", aggregateType: "lead",
      aggregateId: "lead_1", eventType: "lead.created", schemaVersion: 1, idempotencyKey: "key_1", payload: { value: 2 },
    })).rejects.toBeInstanceOf(OutboxPayloadConflictError);
  });
  it("uses database-time lease fencing for delivery, retry and expiry recovery", async () => {
    const delivered = db([[{ event_id: "evt_1" }]]);
    await markOutboxDelivered(delivered as never, "evt_1", "worker-1", BigInt("7"), "attempt-1");
    expect((delivered.query.mock.calls[0]?.[0] as string)).toContain("lease_until > now()");
    expect((delivered.query.mock.calls[0]?.[0] as string)).toContain("lease_token=$3::bigint");

    const retry = db([[{ event_id: "evt_1", state: "dead_letter" }]]);
    await markOutboxRetryable(retry as never, "evt_1", "worker-1", BigInt("7"), "attempt_limit", 1, "attempt-2");
    expect((retry.query.mock.calls[0]?.[0] as string)).toContain("attempt_outcome");
    expect((retry.query.mock.calls[0]?.[0] as string)).toContain("lease_until IS NOT NULL AND o.lease_until > now()");

    const recovery = db([[{ event_id: "evt_1", state: "retryable" }]]);
    await recoverExpiredOutboxLeases(recovery as never, new Date("2000-01-01T00:00:00.000Z"));
    const recoverySql = recovery.query.mock.calls[0]?.[0] as string;
    expect(recoverySql).toContain("lease_until <= now()");
    expect(recoverySql).toContain("FOR UPDATE SKIP LOCKED");
    expect(recoverySql).toContain("previous_lease_owner");
    expect(recoverySql).not.toContain("$1");
  });
  it("requires durable dispatch-start fencing before provider I/O", () => {
    const outbox = readFileSync(resolve(process.cwd(), "lib/server/database/transaction-outbox.ts"), "utf8");
    const runtime = readFileSync(resolve(process.cwd(), "lib/server/database/batch09c-outbox-runtime.test.ts"), "utf8");
    expect(outbox).toContain("markOutboxDispatchStarted");
    expect(outbox).toContain("await markOutboxDispatchStarted(");
    expect(outbox).toContain("dispatchStarted");
    expect(outbox).toContain("`${attemptId}:dispatch-start`");
    expect(runtime).toContain('runOutboxWorkerCycle(pool, "worker-dispatch"');
    expect(runtime).toContain("dispatchStarted.resolve()");
    expect(runtime).toContain('await expect(workerCycle).rejects.toThrow("Stale")');
  });
  it("retains scenario-level evidence when mandatory runtime validation fails", () => {
    const report = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-report.mjs"), "utf8");
    const transport = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-transport-faults.mjs"), "utf8");
    const outbox = readFileSync(resolve(process.cwd(), "scripts/postgres-runtime-outbox-acceptance.mjs"), "utf8");
    expect(report).toContain("export function summarizeVitestReport");
    expect(transport).toContain("rawReportSummary?.scenarioResults");
    expect(outbox).toContain("rawReportSummary?.scenarioResults");
  });
  it("preserves bigint lease tokens and applies receipt-derived location scope to recovery", async () => {
    const executor = db([[{ event_id: "evt_test01" }]]);
    await markOutboxDelivered(executor as never, "evt_test01", "worker-a", "9007199254740993", "att_test01");
    expect((executor.query.mock.calls as unknown as Array<[string, readonly unknown[]]>)[0]?.[1]?.[2]).toBe("9007199254740993");
    const recovery = db([[{ event_id: "evt_test01", state: "retryable" }]]);
    await replayDeadLetter(recovery as never, "evt_test01", { organizationId: "org_test01", userId: "usr_test01", locationIds: ["loc_test01"], capabilities: ["transaction.outbox.replay"] });
    const [sql, values] = (recovery.query.mock.calls as unknown as Array<[string, readonly unknown[]]>)[0] ?? [];
    expect(sql).toContain("transaction_receipts");
    expect(values?.[3]).toEqual(["loc_test01"]);
  });
  it("persists a business mutation and receipt through one transaction boundary", async () => {
    const executor = db([[], [], [], [], [], [{ receipt_id: "r1" }]]);
    const result = await withReceiptTransaction(executor as never, { userId: "usr_actor1", organizationId: "org_demo01" }, { receiptId: "r1", organizationId: "org_demo01", operationId: "op1", operationType: "lead.create", schemaVersion: 1, idempotencyKey: "k1", requestFingerprint: "f1", actorUserId: "usr_actor1", authorizationProvenance: { capability: "lead.create" }, outcome: "committed" }, async (transaction) => { await transaction.query("INSERT INTO leads(id) VALUES($1)", ["lead_1"]); return "lead_1"; });
    expect(result.receipt).toMatchObject({ receipt_id: "r1" });
    expect(executor.query).toHaveBeenCalledWith("COMMIT");
  });
});
