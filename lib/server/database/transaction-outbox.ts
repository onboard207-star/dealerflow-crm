import type { SqlExecutor } from "@/lib/server/data";
import type { DatabasePool, TenantDatabaseContext } from "@/lib/server/database/tenant-transaction";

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
  /** Empty or omitted requests organization-scoped records and requires the explicit organization capability. */
  locationIds?: readonly string[];
}

const ORGANIZATION_REPLAY_CAPABILITY = "transaction.outbox.replay.organization";
const ORGANIZATION_RECONCILIATION_CAPABILITY = "transaction.outbox.reconcile.organization";

export type OutboxReconciliationOutcome = "delivered" | "retryable" | "dead_letter";
export type OutboxLeaseToken = number | string | bigint;

export type OutboxDispatchResult =
  | { outcome: "delivered"; evidence?: Record<string, unknown> }
  | { outcome: "retryable" | "dead_letter" | "unknown"; errorCode: string; maxAttempts: number; evidence?: Record<string, unknown> };

export interface OutboxWorkerCycleResult {
  claimed: number;
  completed: number;
  outcomes: Array<{ eventId: string; outcome: OutboxState }>;
}

export class OutboxPayloadConflictError extends Error {
  constructor() {
    super("Outbox idempotency key is already bound to a different event payload.");
    this.name = "OutboxPayloadConflictError";
  }
}

function normalizeLeaseToken(token: OutboxLeaseToken): string {
  if (typeof token === "number") {
    if (!Number.isSafeInteger(token) || token < 0) throw new Error("Outbox lease token must be a non-negative safe integer.");
    return String(token);
  }
  const normalized = String(token).trim();
  if (!/^\d+$/.test(normalized)) throw new Error("Outbox lease token must be a non-negative integer.");
  return normalized;
}

export async function appendOutboxEvent(db: SqlExecutor, event: OutboxEventInput) {
  const payload = JSON.stringify(event.payload);
  const result = await db.query<Record<string, unknown>>(
    `WITH inserted AS (
       INSERT INTO transaction_outbox (event_id,organization_id,receipt_id,aggregate_type,aggregate_id,event_type,schema_version,idempotency_key,payload)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9::jsonb)
       ON CONFLICT (organization_id,idempotency_key) DO NOTHING
       RETURNING *
     ), candidates AS (
       SELECT inserted.*, false AS replayed FROM inserted
       UNION ALL
       SELECT existing.*, true AS replayed
         FROM transaction_outbox existing
        WHERE existing.organization_id=$2
          AND existing.idempotency_key=$8
          AND NOT EXISTS (SELECT 1 FROM inserted)
     )
     SELECT candidates.*,
       CASE WHEN candidates.replayed AND (
         candidates.event_id IS DISTINCT FROM $1
         OR candidates.receipt_id IS DISTINCT FROM $3
         OR candidates.aggregate_type IS DISTINCT FROM $4
         OR candidates.aggregate_id IS DISTINCT FROM $5
         OR candidates.event_type IS DISTINCT FROM $6
         OR candidates.schema_version IS DISTINCT FROM $7
         OR candidates.payload IS DISTINCT FROM $9::jsonb
       ) THEN 'conflict' ELSE 'accepted' END AS replay_status
     FROM candidates`,
    [event.eventId,event.organizationId,event.receiptId,event.aggregateType,event.aggregateId,event.eventType,event.schemaVersion,event.idempotencyKey,payload],
  );
  const row = result.rows[0] ?? null;
  if (row?.replay_status === "conflict") throw new OutboxPayloadConflictError();
  return row;
}

export async function claimOutboxBatch(db: SqlExecutor, workerId: string, limit: number, leaseSeconds: number) {
  const result = await db.query<Record<string, unknown>>(
    `WITH due AS (SELECT event_id FROM transaction_outbox WHERE state IN ('pending','retryable') AND next_attempt_at<=now() ORDER BY created_at,event_id FOR UPDATE SKIP LOCKED LIMIT $1)
     UPDATE transaction_outbox o SET state='leased', lease_owner=$2, lease_token=o.lease_token+1, lease_until=now() + ($3::text || ' seconds')::interval, attempt_count=o.attempt_count+1
     FROM due WHERE o.event_id=due.event_id RETURNING o.*`, [limit, workerId, leaseSeconds],
  );
  return result.rows;
}

/**
 * Durably records that the leased event is about to cross the external
 * dispatch boundary. This short transaction is committed before the provider
 * is invoked. If the worker dies after this point, lease recovery must hold
 * the event in `unknown` until an authorized reconciliation establishes the
 * external outcome; it must never silently requeue the event.
 */
export async function markOutboxDispatchStarted(
  db: SqlExecutor,
  eventId: string,
  workerId: string,
  leaseToken: OutboxLeaseToken,
  attemptId: string,
) {
  const normalizedLeaseToken = normalizeLeaseToken(leaseToken);
  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (
       UPDATE transaction_outbox
          SET last_error_code='dispatch_started',
              last_error_context=COALESCE(last_error_context,'{}'::jsonb) || jsonb_build_object(
                'dispatchStarted', true,
                'dispatchStartedAt', now(),
                'dispatchWorker', $2,
                'dispatchLeaseToken', $3::bigint
              )
        WHERE event_id=$1 AND state='leased' AND lease_owner=$2
          AND lease_token=$3::bigint AND lease_until IS NOT NULL AND lease_until > now()
        RETURNING *
     ), attempt AS (
       INSERT INTO transaction_outbox_delivery_attempts
         (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence)
       SELECT $4, organization_id, event_id, lease_owner, lease_token, 'unknown', 'dispatch_started',
              jsonb_build_object('dispatchStarted', true, 'dispatchStartedAt', now())
         FROM updated
        RETURNING attempt_id
     )
     SELECT updated.* FROM updated JOIN attempt ON true`,
    [eventId, workerId, normalizedLeaseToken, attemptId],
  );
  if (!result.rows[0]) throw new Error("Stale outbox worker or expired lease before dispatch.");
  return result.rows[0];
}

/**
 * Runs one bounded worker cycle using the existing claim/finalization primitives.
 * Each claim and completion uses an independent pool connection. Unknown dispatch
 * outcomes are persisted as unknown and are never retried implicitly.
 */
export async function runOutboxWorkerCycle(
  pool: DatabasePool,
  workerId: string,
  limit: number,
  leaseSeconds: number,
  context: TenantDatabaseContext,
  dispatch: (event: Record<string, unknown>) => Promise<OutboxDispatchResult>,
): Promise<OutboxWorkerCycleResult> {
  const claimClient = await pool.connect();
  let claimed: Array<Record<string, unknown>>;
  try {
    await claimClient.query("BEGIN");
    await claimClient.query(
      "SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)",
      [context.userId, context.organizationId],
    );
    claimed = await claimOutboxBatch(claimClient as unknown as SqlExecutor, workerId, limit, leaseSeconds);
    await claimClient.query("COMMIT");
  } catch (error) {
    await claimClient.query("ROLLBACK").catch(() => undefined);
    claimClient.release(error instanceof Error ? error : new Error(String(error)));
    throw error;
  }
  claimClient.release();

  const outcomes: OutboxWorkerCycleResult["outcomes"] = [];
  for (const event of claimed) {
    const eventId = String(event.event_id);
    const token = normalizeLeaseToken(event.lease_token as OutboxLeaseToken);
    const attemptId = `outbox:${eventId}:${String(event.attempt_count ?? "0")}`;

    // Persist the dispatch boundary before invoking the external provider.
    // This is intentionally a separate short transaction so the worker never
    // holds a database transaction open while performing external I/O.
    const dispatchStartClient = await pool.connect();
    try {
      await dispatchStartClient.query("BEGIN");
      await dispatchStartClient.query(
        "SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)",
        [context.userId, context.organizationId],
      );
      await markOutboxDispatchStarted(
        dispatchStartClient as unknown as SqlExecutor,
        eventId,
        workerId,
        token,
        `${attemptId}:dispatch-start`,
      );
      await dispatchStartClient.query("COMMIT");
    } catch (error) {
      await dispatchStartClient.query("ROLLBACK").catch(() => undefined);
      dispatchStartClient.release(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    dispatchStartClient.release();

    let result: OutboxDispatchResult;
    try {
      result = await dispatch(event);
    } catch (error) {
      result = {
        outcome: "unknown",
        errorCode: "dispatch_exception",
        maxAttempts: 1,
        evidence: { error: error instanceof Error ? error.message : String(error) },
      };
    }

    const completionClient = await pool.connect();
    try {
      await completionClient.query("BEGIN");
      await completionClient.query(
        "SELECT set_config('app.user_id',$1,true), set_config('app.organization_id',$2,true)",
        [context.userId, context.organizationId],
      );
      if (result.outcome === "delivered") {
        await markOutboxDelivered(completionClient as unknown as SqlExecutor, eventId, workerId, token, `${attemptId}:terminal`);
      } else {
        await markOutboxRetryable(
          completionClient as unknown as SqlExecutor,
          eventId,
          workerId,
          token,
          result.errorCode,
          result.maxAttempts,
          `${attemptId}:terminal`,
          result.outcome,
          result.evidence,
        );
      }
      await completionClient.query("COMMIT");
      outcomes.push({ eventId, outcome: result.outcome });
    } catch (error) {
      await completionClient.query("ROLLBACK").catch(() => undefined);
      completionClient.release(error instanceof Error ? error : new Error(String(error)));
      throw error;
    }
    completionClient.release();
  }
  return { claimed: claimed.length, completed: outcomes.length, outcomes };
}

export async function markOutboxDelivered(db: SqlExecutor, eventId: string, workerId: string, leaseToken: OutboxLeaseToken, attemptId: string) {
  const normalizedLeaseToken = normalizeLeaseToken(leaseToken);
  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (UPDATE transaction_outbox SET state='delivered',delivered_at=now(),lease_owner=NULL,lease_until=NULL WHERE event_id=$1 AND state='leased' AND lease_owner=$2 AND lease_token=$3::bigint AND lease_until IS NOT NULL AND lease_until > now() RETURNING *),
      attempt AS (INSERT INTO transaction_outbox_delivery_attempts (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome) SELECT $4,organization_id,event_id,$2,lease_token,'delivered' FROM updated RETURNING attempt_id)
     SELECT * FROM updated`,
    [eventId, workerId, normalizedLeaseToken, attemptId],
  );
  if (!result.rows[0]) throw new Error("Stale outbox worker or expired lease.");
  return result.rows[0];
}

export async function markOutboxRetryable(
  db: SqlExecutor,
  eventId: string,
  workerId: string,
  leaseToken: OutboxLeaseToken,
  errorCode: string,
  maxAttempts: number,
  attemptId: string,
  outcome: "retryable" | "dead_letter" | "unknown" = "retryable",
  evidence?: Record<string, unknown>,
) {
  const normalizedLeaseToken = normalizeLeaseToken(leaseToken);
  const result = await db.query<Record<string, unknown>>(
    `WITH eligible AS (
       SELECT o.event_id, o.attempt_count, o.lease_owner AS previous_lease_owner,
         CASE WHEN $6='unknown' THEN 'unknown' WHEN $6='dead_letter' OR o.attempt_count >= $4 THEN 'dead_letter' ELSE 'retryable' END AS next_state,
         CASE WHEN $6='unknown' THEN 'unknown' WHEN $6='dead_letter' OR o.attempt_count >= $4 THEN 'dead_letter' ELSE 'retryable' END AS attempt_outcome,
         now() AS db_now
         FROM transaction_outbox o
        WHERE o.event_id=$1 AND o.state='leased' AND o.lease_owner=$2 AND o.lease_token=$3::bigint
          AND o.lease_until IS NOT NULL AND o.lease_until > now()
     ), updated AS (
       UPDATE transaction_outbox o
          SET state=eligible.next_state,
              next_attempt_at=CASE WHEN eligible.next_state IN ('unknown','dead_letter') THEN o.next_attempt_at
                ELSE eligible.db_now + (LEAST(3600, power(2, GREATEST(o.attempt_count-1,0)) * 5)::text || ' seconds')::interval END,
              last_error_code=$5, last_error_context=$8, lease_owner=NULL, lease_until=NULL
         FROM eligible
        WHERE o.event_id=eligible.event_id
        RETURNING o.*
     ), attempt AS (
       INSERT INTO transaction_outbox_delivery_attempts (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence)
       SELECT $7, updated.organization_id, updated.event_id, eligible.previous_lease_owner, updated.lease_token, eligible.attempt_outcome, $5, $8
         FROM updated JOIN eligible USING (event_id)
        RETURNING attempt_id, event_id
     )
     SELECT updated.* FROM updated JOIN attempt USING (event_id)`,
    [eventId, workerId, normalizedLeaseToken, maxAttempts, errorCode, outcome, attemptId, evidence ? JSON.stringify(evidence) : null],
  );
  if (!result.rows[0]) throw new Error("Stale outbox worker or expired lease.");
  return result.rows[0];
}

export async function recoverExpiredOutboxLeases(db: SqlExecutor, ignoredNow?: Date) {
  void ignoredNow;
  const result = await db.query<Record<string, unknown>>(
    `WITH expired AS (
      SELECT o.event_id, o.organization_id, o.lease_token,
             o.lease_owner AS previous_lease_owner,
             CASE WHEN o.last_error_code='dispatch_started' OR o.last_error_context->>'dispatchStarted'='true' THEN 'unknown' ELSE 'retryable' END AS next_state,
             CASE WHEN o.last_error_code='dispatch_started' OR o.last_error_context->>'dispatchStarted'='true' THEN 'unknown' ELSE 'retryable' END AS attempt_outcome,
             now() AS db_now
        FROM transaction_outbox o
       WHERE o.state='leased' AND o.lease_until IS NOT NULL AND o.lease_until <= now()
       FOR UPDATE SKIP LOCKED
    ), updated AS (
      UPDATE transaction_outbox o
         SET state=expired.next_state,
             lease_owner=NULL,
             lease_until=NULL,
             next_attempt_at=expired.db_now,
             last_error_context=COALESCE(o.last_error_context,'{}'::jsonb) || jsonb_build_object(
               'leaseExpiredAt', expired.db_now,
               'previousLeaseOwner', expired.previous_lease_owner,
               'leaseToken', expired.lease_token,
               'dispatchStarted', expired.attempt_outcome='unknown'
             )
        FROM expired
       WHERE o.event_id=expired.event_id
       RETURNING o.*
    ), attempts AS (
      INSERT INTO transaction_outbox_delivery_attempts
        (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence)
      SELECT 'lease-expired:' || updated.event_id || ':' || updated.lease_token,
             updated.organization_id, updated.event_id, COALESCE(expired.previous_lease_owner,'lease-recovery'), updated.lease_token,
             expired.attempt_outcome,
             CASE WHEN expired.attempt_outcome='unknown' THEN 'dispatch_started' ELSE 'lease_expired' END,
             jsonb_build_object('recoveredAt',expired.db_now,'previousLeaseOwner',expired.previous_lease_owner,'leaseToken',updated.lease_token,'dispatchStarted',expired.attempt_outcome='unknown')
        FROM updated JOIN expired USING (event_id)
      ON CONFLICT (attempt_id) DO NOTHING
      RETURNING event_id
    )
    SELECT updated.* FROM updated JOIN attempts USING (event_id)`, [],
  );
  return result.rows;
}

export async function replayDeadLetter(db: SqlExecutor, eventId: string, actor: OutboxRecoveryActor) {
  if (!actor.capabilities.includes("transaction.outbox.replay")) throw new Error("Outbox replay capability is required.");
  const organizationWide = !actor.locationIds?.length;
  if (organizationWide && !actor.capabilities.includes(ORGANIZATION_REPLAY_CAPABILITY)) {
    throw new Error("Organization-wide outbox replay capability is required.");
  }
  const result = await db.query<Record<string, unknown>>(
    `UPDATE transaction_outbox o SET state='retryable', next_attempt_at=now(), last_error_code=NULL
     WHERE o.organization_id=$1 AND o.event_id=$2 AND o.state='dead_letter'
       AND EXISTS (SELECT 1 FROM organization_memberships m WHERE m.organization_id=$1 AND m.user_id=$3 AND m.status='active')
       AND EXISTS (
         SELECT 1 FROM transaction_receipts r
          WHERE r.organization_id=o.organization_id AND r.receipt_id=o.receipt_id
            AND ((r.location_id IS NOT NULL AND r.location_id=ANY($4::text[])) OR (r.location_id IS NULL AND $5::boolean))
       ) RETURNING o.*`, [actor.organizationId, eventId, actor.userId, actor.locationIds ?? [], organizationWide],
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
  const organizationWide = !actor.locationIds?.length;
  if (organizationWide && !actor.capabilities.includes(ORGANIZATION_RECONCILIATION_CAPABILITY)) {
    throw new Error("Organization-wide outbox reconciliation capability is required.");
  }
  if (outcome === "retryable" && evidence.dispatchEffectAbsent !== true) {
    throw new Error("Retrying an unknown delivery requires evidence that no external effect occurred.");
  }
  if (outcome === "delivered" && evidence.deliveryConfirmed !== true) {
    throw new Error("Marking an unknown delivery complete requires delivery confirmation evidence.");
  }

  const result = await db.query<Record<string, unknown>>(
    `WITH updated AS (
      UPDATE transaction_outbox o
         SET state=$3, delivered_at=CASE WHEN $3='delivered' THEN now() ELSE delivered_at END,
             last_error_context=$4, lease_owner=NULL, lease_until=NULL
       WHERE o.organization_id=$1 AND o.event_id=$2 AND o.state='unknown'
         AND EXISTS (
           SELECT 1 FROM organization_memberships m
            WHERE m.organization_id=$1 AND m.user_id=$5 AND m.status='active'
         )
         AND EXISTS (
           SELECT 1 FROM transaction_receipts r
            WHERE r.organization_id=o.organization_id AND r.receipt_id=o.receipt_id
              AND ((r.location_id IS NOT NULL AND r.location_id=ANY($7::text[])) OR (r.location_id IS NULL AND $8::boolean))
         )
       RETURNING *
    ), attempt AS (
      INSERT INTO transaction_outbox_delivery_attempts
        (attempt_id,organization_id,event_id,lease_owner,lease_token,outcome,error_code,evidence)
      SELECT $6 || ':' || md5($4::text), organization_id, event_id, 'reconciler:' || $5, lease_token, $3, NULL, $4
        FROM updated
      RETURNING attempt_id
    )
    SELECT * FROM updated`,
    [actor.organizationId, eventId, outcome, JSON.stringify(evidence), actor.userId, `reconcile:${eventId}:${outcome}`, actor.locationIds ?? [], organizationWide],
  );
  if (!result.rows[0]) throw new Error("Unknown outbox event is absent or outside the actor scope.");
  return result.rows[0];
}
