import type { SqlExecutor } from "@/lib/server/data";
import { withTenantDatabaseContext, type DatabasePool, type TenantDatabaseContext } from "@/lib/server/database/tenant-transaction";

export type ReceiptOutcome = "committed" | "rejected" | "unknown" | "reconciled";
export type ReconciliationStatus = "not_required" | "pending" | "resolved" | "conflict";

export interface TransactionReceiptInput {
  receiptId: string; organizationId: string; locationId?: string; operationId: string;
  operationType: string; schemaVersion: number; idempotencyKey: string;
  requestFingerprint: string; actorUserId: string;
  authorizationProvenance: Record<string, unknown>;
  entityType?: string; entityId?: string; outcome: ReceiptOutcome;
  committedEvidence?: Record<string, unknown>;
}

export interface TransactionReceipt extends TransactionReceiptInput {
  reconciliationStatus: ReconciliationStatus; createdAt: string;
}

export interface ReceiptReconciliationActor {
  userId: string; organizationId: string; locationIds: readonly string[]; capabilities: readonly string[];
}

const ORGANIZATION_RECONCILIATION_CAPABILITY = "transaction.receipt.reconcile.organization";

export class ReceiptConflictError extends Error {
  constructor(message = "Idempotency key conflicts with a different request fingerprint.") {
    super(message); this.name = "ReceiptConflictError";
  }
}

export async function lockReceiptOperation(db: SqlExecutor, organizationId: string, operationId: string) {
  await db.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [`receipt:${organizationId}:${operationId}`]);
}

export async function findReceipt(db: SqlExecutor, organizationId: string, operationId: string) {
  const result = await db.query<Record<string, unknown>>(
    `SELECT * FROM transaction_receipts WHERE organization_id=$1 AND operation_id=$2 LIMIT 1`,
    [organizationId, operationId],
  );
  return result.rows[0] ?? null;
}

export async function createReceipt(db: SqlExecutor, input: TransactionReceiptInput) {
  await lockReceiptOperation(db, input.organizationId, input.operationId);
  const existing = await db.query<{ request_fingerprint: string }>(
    `SELECT request_fingerprint FROM transaction_receipts WHERE organization_id=$1 AND idempotency_key=$2 AND schema_version=$3 LIMIT 1`,
    [input.organizationId, input.idempotencyKey, input.schemaVersion],
  );
  if (existing.rows[0] && existing.rows[0].request_fingerprint !== input.requestFingerprint) throw new ReceiptConflictError();
  if (existing.rows[0]) return existing.rows[0];
  const result = await db.query<Record<string, unknown>>(
    `INSERT INTO transaction_receipts (receipt_id,organization_id,location_id,operation_id,operation_type,schema_version,idempotency_key,request_fingerprint,actor_user_id,authorization_provenance,entity_type,entity_id,outcome,committed_evidence,reconciliation_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,CASE WHEN $13='unknown' THEN 'pending' ELSE 'not_required' END) RETURNING *`,
    [input.receiptId,input.organizationId,input.locationId ?? null,input.operationId,input.operationType,input.schemaVersion,input.idempotencyKey,input.requestFingerprint,input.actorUserId,JSON.stringify(input.authorizationProvenance),input.entityType ?? null,input.entityId ?? null,input.outcome,input.committedEvidence ? JSON.stringify(input.committedEvidence) : null],
  );
  return result.rows[0];
}

/** Executes a business mutation and its receipt in one tenant-scoped transaction. */
export async function withReceiptTransaction<Result>(pool: DatabasePool, context: TenantDatabaseContext, input: TransactionReceiptInput, mutation: (db: SqlExecutor) => Promise<Result>) {
  return withTenantDatabaseContext(pool, context, async (client) => {
    const result = await mutation(client as unknown as SqlExecutor);
    const receipt = await createReceipt(client as unknown as SqlExecutor, input);
    return { result, receipt };
  });
}

export async function reconcileReceipt(
  db: SqlExecutor,
  actor: ReceiptReconciliationActor,
  operationId: string,
  evidence: Record<string, unknown>,
) {
  if (!actor.capabilities.includes("transaction.receipt.reconcile")) throw new Error("Receipt reconciliation capability is required.");
  const organizationWide = actor.locationIds.length === 0;
  if (organizationWide && !actor.capabilities.includes(ORGANIZATION_RECONCILIATION_CAPABILITY)) {
    throw new Error("Organization-wide receipt reconciliation capability is required.");
  }
  await lockReceiptOperation(db, actor.organizationId, operationId);
  const result = await db.query<Record<string, unknown>>(
    `UPDATE transaction_receipts SET outcome='reconciled', reconciliation_status='resolved', committed_evidence=$3, reconciled_at=now()
     WHERE organization_id=$1 AND operation_id=$2 AND outcome='unknown' AND reconciliation_status='pending'
       AND actor_user_id=$5
       AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=$1 AND m.user_id=$5 AND m.status='active')
       AND ((location_id IS NOT NULL AND location_id = ANY($4::text[])) OR (location_id IS NULL AND $6::boolean)) RETURNING *`,
    [actor.organizationId, operationId, JSON.stringify(evidence), actor.locationIds, actor.userId, organizationWide],
  );
  if (!result.rows[0]) throw new Error("Receipt is absent, already resolved, or outside the actor scope.");
  return result.rows[0];
}
