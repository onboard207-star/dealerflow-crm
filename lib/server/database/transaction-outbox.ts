import type { SqlExecutor } from "@/lib/server/data";

export type OutboxState = "pending" | "leased" | "delivered" | "retryable" | "dead_letter" | "unknown";

export interface OutboxEventInput {
  eventId: string; organizationId: string; receiptId: string; aggregateType: string;
  aggregateId: string; eventType: string; schemaVersion: number; idempotencyKey: string;
  payload: Record<string, unknown>;
}

export interface OutboxRecoveryActor {
  organizationId: string;
  userId: string;
  capabilities: readonly string[];
}

export type OutboxReconciliationOutcome = "delivered" | "retryable" | "dead_letter";

export async function appendOutboxEvent(db: SqlExecutor, event: OutboxEventInput) {
  const result = await db.query<Record<string, unknown>>(
    `INSERT INTO transaction_outbox (event_id,organization_id,receipt_id,aggregate_type,aggregate_id,event_type,schema_version,idempotency_key,payload)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT (organization_id,idempotency_key) DO NOTHING RETURNING *`,
    [event.eventId,event.organizationId,event.receiptId,event.aggregateType,event.aggregateId,event.eventType,event.schemaVersion,event.idempotencyKey,JSON.stringify(event.payload)],
  );
  return result.rows[0] ?? null;
}

export async function claimOutboxBatch(db: SqlExecutor, workerId: string, limit: number, leaseSeconds: number) {
  const result = await db.query<Record<string, unknown>>(
    `WITH due AS (SELECT event_id FROM transaction_outbox WHERE state IN ('pending','retryable') AND next_attempt_at<=now() ORDER BY created_at,event_id FOR UPDATE SKIP LOCKED LIMIT $1)
     UPDATE transaction_outbox o SET state='leased', lease_owner=$2, lease_token=o.lease_token+1, lease_until=now() + ($3::text || ' seconds')::interval, attempt_count=o.attempt_count+1
     FROM due WHERE o.event_id=due.event_id RETURNING o.*`, [limit, workerId, leaseSeconds],
  );
  return result.rows;
}

export async function markOutboxDelivered(db: SqlExecutor, eventId: string, workerId: string, leaseToken: number, attemptId: string) {
  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (UPDATE transaction_outbox SET state='delivered',delivered_at=now(),lease_owner=NULL,lease_until=NULL WHERE event_id=$1 AND state='leased' AND lease_owner=$2 AND lease_token=$3 RETURNING *),
      attempt AS (INSERT INTO transaction_outbox_delivery_attempts (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome) SELECT $4,organization_id,event_id,$2,lease_token,'delivered' FROM updated RETURNING attempt_id)
     SELECT * FROM updated`,
    [eventId, workerId, leaseToken, attemptId],
  );
  if (!result.rows[0]) throw new Error("Stale outbox worker or expired lease.");
  return result.rows[0];
}

export async function markOutboxRetryable(
  db: SqlExecutor,
  eventId: string,
  workerId: string,
  leaseToken: number,
  errorCode: string,
  maxAttempts: number,
  attemptId: string,
  outcome: "retryable" | "dead_letter" | "unknown" = "retryable",
  evidence?: Record<string, unknown>,
) {
  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (UPDATE transaction_outbox SET state=CASE WHEN $6='unknown' THEN 'unknown' WHEN attempt_count >= $4 THEN 'dead_letter' ELSE 'retryable' END,
      next_attempt_at=now() + (LEAST(3600, power(2, GREATEST(attempt_count-1,0)) * 5)::text || ' seconds')::interval,
      last_error_code=$5, last_error_context=$8, lease_owner=NULL, lease_until=NULL
      WHERE event_id=$1 AND state='leased' AND lease_owner=$2 AND lease_token=$3 RETURNING *),
      attempt AS (INSERT INTO transaction_outbox_delivery_attempts (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence) SELECT $7,organization_id,event_id,$2,lease_token,$6,$5,$8 FROM updated RETURNING attempt_id)
     SELECT * FROM updated`,
    [eventId, workerId, leaseToken, maxAttempts, errorCode, outcome, attemptId, evidence ? JSON.stringify(evidence) : null],
  );
  if (!result.rows[0]) throw new Error("Stale outbox worker or expired lease.");
  return result.rows[0];
}

export async function recoverExpiredOutboxLeases(db: SqlExecutor, now = new Date()) {
  const result = await db.query<Record<string, unknown>>(
    `WITH expired AS (
      UPDATE transaction_outbox
         SET state=CASE WHEN last_error_code='dispatch_started' THEN 'unknown' ELSE 'retryable' END,
             lease_owner=NULL, lease_until=NULL, next_attempt_at=$1
       WHERE state='leased' AND lease_until IS NOT NULL AND lease_until < $1
       RETURNING *
    ), attempts AS (
      INSERT INTO transaction_outbox_delivery_attempts
        (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence)
      SELECT 'lease-expired:' || event_id || ':' || extract(epoch FROM $1::timestamptz)::text,
             organization_id, event_id, COALESCE(lease_owner,'lease-recovery'), lease_token,
             CASE WHEN last_error_code='dispatch_started' THEN 'unknown' ELSE 'retryable' END,
             CASE WHEN last_error_code='dispatch_started' THEN 'dispatch_started' ELSE 'lease_expired' END,
             jsonb_build_object('recoveredAt',$1::timestamptz,'dispatchStarted',last_error_code='dispatch_started')
        FROM expired
      ON CONFLICT (attempt_id) DO NOTHING
      RETURNING event_id
    )
    SELECT expired.* FROM expired JOIN attempts USING (event_id)`, [now.toISOString()],
  );
  return result.rows;
}

export async function replayDeadLetter(db: SqlExecutor, eventId: string, actor: { organizationId: string; userId: string; capabilities: readonly string[] }) {
  if (!actor.capabilities.includes("transaction.outbox.replay")) throw new Error("Outbox replay capability is required.");
  const result = await db.query<Record<string, unknown>>(
    `UPDATE transaction_outbox SET state='retryable', next_attempt_at=now(), last_error_code=NULL
     WHERE organization_id=$1 AND event_id=$2 AND state='dead_letter'
       AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=$1 AND m.user_id=$3 AND m.status='active') RETURNING *`, [actor.organizationId, eventId, actor.userId],
  );
  if (!result.rows[0]) throw new Error("Dead-letter event is absent or not eligible for replay.");
  return result.rows[0];
}

/**
 * Resolves an unknown delivery only after an authorized actor supplies evidence.
 * Unknown outcomes are never moved back to retryable implicitly by lease recovery.
 */
export async function reconcileUnknownOutbox(
  db: SqlExecutor,
  eventId: string,
  actor: OutboxRecoveryActor,
  outcome: OutboxReconciliationOutcome,
  evidence: Record<string, unknown>,
) {
  if (!actor.capabilities.includes("transaction.outbox.reconcile")) {
    throw new Error("Outbox reconciliation capability is required.");
  }
  if (outcome === "retryable" && evidence.dispatchEffectAbsent !== true) {
    throw new Error("Retrying an unknown delivery requires evidence that no external effect occurred.");
  }
  if (outcome === "delivered" && evidence.deliveryConfirmed !== true) {
    throw new Error("Marking an unknown delivery complete requires delivery confirmation evidence.");
  }

  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (
      UPDATE transaction_outbox
         SET state=$3, delivered_at=CASE WHEN $3='delivered' THEN now() ELSE delivered_at END,
             last_error_context=$4, lease_owner=NULL, lease_until=NULL
       WHERE organization_id=$1 AND event_id=$2 AND state='unknown'
         AND EXISTS (
           SELECT 1 FROM organization_memberships m
            WHERE m.organization_id=$1 AND m.user_id=$5 AND m.status='active'
         )
       RETURNING *
    ), attempt AS (
      INSERT INTO transaction_outbox_delivery_attempts
        (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence)
      SELECT $6, organization_id, event_id, 'reconciler:' || $5, lease_token, $3, NULL, $4
        FROM updated
      RETURNING attempt_id
    )
    SELECT * FROM updated`,
    [actor.organizationId, eventId, outcome, JSON.stringify(evidence), actor.userId, `reconcile:${eventId}:${Date.now()}`],
  );
  if (!result.rows[0]) throw new Error("Unknown outbox event is absent or outside the actor scope.");
  return result.rows[0];
}
