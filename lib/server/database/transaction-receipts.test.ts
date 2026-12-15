import { describe, expect, it, vi } from "vitest";
import { createReceipt, reconcileReceipt, ReceiptConflictError } from "./transaction-receipts";
import type { SqlExecutor } from "@/lib/server/data";

const db = (rows: Array<Record<string, unknown>> = []) => ({ query: vi.fn(async () => ({ rows })) });
const input = { receiptId: "rct_test001", organizationId: "org_test01", operationId: "op_test01", operationType: "lead.create", schemaVersion: 1, idempotencyKey: "lead:test", requestFingerprint: "sha256:test", actorUserId: "usr_test01", authorizationProvenance: { capabilities: ["lead.create"] }, outcome: "unknown" as const };

describe("transaction receipt safeguards", () => {
  it("rejects changed-payload replay", async () => {
    const executor = db([{ request_fingerprint: "sha256:original" }]);
    await expect(createReceipt(executor as unknown as SqlExecutor, { ...input, requestFingerprint: "sha256:changed" })).rejects.toBeInstanceOf(ReceiptConflictError);
  });
  it("requires reconciliation capability", async () => {
    await expect(reconcileReceipt(db() as unknown as SqlExecutor, { userId: "usr_test01", organizationId: "org_test01", locationIds: [], capabilities: [] }, "op_test01", {})).rejects.toThrow("capability");
  });
});
