import { describe, expect, it, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { createReceipt, reconcileReceipt, ReceiptConflictError, withReceiptTransaction } from "./transaction-receipts";
import { markOutboxDelivered, replayDeadLetter } from "./transaction-outbox";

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

  it("keeps diagnostic failure from skipping mandatory transport and outbox suites", () => {
    const workflow = readFileSync(resolve(process.cwd(), ".github/workflows/postgres-integration.yml"), "utf8");
    expect(workflow).toMatch(/id: transaction_foundation_diagnostic[\s\S]*?continue-on-error: true/);
    expect(workflow).toMatch(/id: transport_fault_acceptance[\s\S]*?if: always\(\) && steps\.runtime_fixtures\.outcome == 'success' && steps\.grant_application_dml\.outcome == 'success'/);
    expect(workflow).toMatch(/id: outbox_acceptance[\s\S]*?if: always\(\) && steps\.runtime_fixtures\.outcome == 'success' && steps\.grant_application_dml\.outcome == 'success'/);
  });

  it("rejects changed-payload idempotency reuse", async () => {
    const executor = db([[], [{ request_fingerprint: "old" }]]);
    await expect(createReceipt(executor as never, { receiptId: "r", organizationId: "o", operationId: "op", operationType: "lead", schemaVersion: 1, idempotencyKey: "k", requestFingerprint: "new", actorUserId: "u", authorizationProvenance: {}, outcome: "committed" })).rejects.toBeInstanceOf(ReceiptConflictError);
  });
  it("requires capability and tenant membership for reconciliation", async () => {
    const executor = db([]);
    await expect(reconcileReceipt(executor as never, { userId: "u", organizationId: "o", locationIds: [], capabilities: [] }, "op", {})).rejects.toThrow("capability");
  });
  it("rejects stale workers and unauthorized dead-letter replay", async () => {
    const executor = db([[]]);
    await expect(markOutboxDelivered(executor as never, "e", "worker-b", 2, "a")).rejects.toThrow("Stale");
    await expect(replayDeadLetter(executor as never, "e", { organizationId: "o", userId: "u", capabilities: [] })).rejects.toThrow("capability");
  });
  it("persists a business mutation and receipt through one transaction boundary", async () => {
    const executor = db([[], [], [], [], [], [{ receipt_id: "r1" }]]);
    const result = await withReceiptTransaction(executor as never, { userId: "usr_actor1", organizationId: "org_demo01" }, { receiptId: "r1", organizationId: "org_demo01", operationId: "op1", operationType: "lead.create", schemaVersion: 1, idempotencyKey: "k1", requestFingerprint: "f1", actorUserId: "usr_actor1", authorizationProvenance: { capability: "lead.create" }, outcome: "committed" }, async (transaction) => { await transaction.query("INSERT INTO leads(id) VALUES($1)", ["lead_1"]); return "lead_1"; });
    expect(result.receipt).toMatchObject({ receipt_id: "r1" });
    expect(executor.query).toHaveBeenCalledWith("COMMIT");
  });
});
