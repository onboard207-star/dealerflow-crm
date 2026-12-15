import type { SqlExecutor } from "@/lib/server/data";

export type OutboxState = "pending" | "leased" | "delivered" | "retryable" | "dead_letter" | "unknown";

export interface OutboxEventInput {
  eventId: string; organizationId: string; receiptId: string; aggregateType: string;
  aggregateId: string; eventType: string; schemaVersion: number; idempotencyKey: string;
  payload: Record<string, unknown>;
}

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

export async function markOutboxRetryable(db: SqlExecutor, eventId: string, workerId: string, leaseToken: number, errorCode: string, maxAttempts: number, attemptId: string, outcome: "retryable" | "dead_letter" | "unknown" = "retryable") {
  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (UPDATE transaction_outbox SET state=CASE WHEN $6='unknown' THEN 'unknown' WHEN attempt_count >= $4 THEN 'dead_letter' ELSE 'retryable' END,
      next_attempt_at=now() + (LEAST(3600, power(2, GREATEST(attempt_count-1,0)) * 5)::text || ' seconds')::interval,
      last_error_code=$5, lease_owner=NULL, lease_until=NULL
     WHERE event_id=$1 AND state='leased' AND lease_owner=$2 AND lease_token=$3 RETURNING *),
      attempt AS (INSERT INTO transaction_outbox_delivery_attempts (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code) SELECT $7,organization_id,event_id,$2,lease_token,$6,$5 FROM updated RETURNING attempt_id)
     SELECT * FROM updated`,
    [eventId, workerId, leaseToken, maxAttempts, errorCode, outcome, attemptId],
  );
  if (!result.rows[0]) throw new Error("Stale outbox worker or expired lease.");
  return result.rows[0];
}

export async function recoverExpiredOutboxLeases(db: SqlExecutor, now = new Date()) {
  const result = await db.query<Record<string, unknown>>(
    `UPDATE transaction_outbox SET state=CASE WHEN last_error_code='dispatch_started' THEN 'unknown' ELSE 'retryable' END, lease_owner=NULL, lease_until=NULL, next_attempt_at=$1
     WHERE state='leased' AND lease_until IS NOT NULL AND lease_until < $1 RETURNING *`, [now.toISOString()],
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
