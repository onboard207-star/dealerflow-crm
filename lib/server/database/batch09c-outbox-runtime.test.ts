import { Pool, type PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { appendOutboxEvent, claimOutboxBatch, markOutboxDelivered, markOutboxRetryable, OutboxPayloadConflictError, recoverExpiredOutboxLeases, reconcileUnknownOutbox, replayDeadLetter, runOutboxWorkerCycle } from "./transaction-outbox";
import { createReceipt } from "./transaction-receipts";
import type { SqlExecutor } from "@/lib/server/data";

const authorized = process.env.CI === "true"
  && process.env.POSTGRES_RUNTIME_ACCEPTANCE === "1"
  && process.env.PGHOST === "127.0.0.1"
  && process.env.PGDATABASE === "dealerflow_test"
  && process.env.DATABASE_URL?.includes("@127.0.0.1:");

if (!authorized) throw new Error("outbox runtime acceptance requires the authorized disposable CI PostgreSQL target");
if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) {
  throw new Error("outbox runtime acceptance cannot receive privileged credentials");
}

const organizationId = "org_batch09c_runtime";
const locationId = "loc_batch09b_runtime";
const userId = "usr_batch09b_runtime";
const betaOrganizationId = "org_batch09b_beta";
const betaUserId = "usr_batch09b_beta";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 8, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
let sequence = 0;

afterAll(async () => pool.end());

type OutboxRow = {
  event_id: string;
  organization_id: string;
  receipt_id: string;
  state: string;
  lease_owner: string | null;
  lease_token: string;
  attempt_count: string | number;
};

function uniqueLabel(label: string): string {
  sequence += 1;
  return `${label}-${Date.now()}-${sequence}`;
}

function leaseToken(value: string | number | bigint | undefined): bigint {
  const token = BigInt(String(value ?? "-1"));
  if (token < BigInt(0)) throw new Error("Outbox lease token must be non-negative.");
  return token;
}

async function withConnection<Result>(organization = organizationId, user = userId, operation: (client: PoolClient) => Promise<Result>): Promise<Result> {
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.organization_id',$1,true), set_config('app.user_id',$2,true)", [organization, user]);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK").catch(() => undefined);
    throw error;
  } finally {
    client.release();
  }
}

async function createEvent(label: string, payload: Record<string, unknown> = { label: "synthetic outbox acceptance" }) {
  const suffix = uniqueLabel(label);
  const eventId = `evt_batch09c_${suffix}`;
  const receiptId = `rcpt_batch09c_${suffix}`;
  const idempotencyKey = `outbox:${suffix}`;
  const operationId = `outbox-runtime:${suffix}`;
  await withConnection(organizationId, userId, async (client) => {
    await createReceipt(client as unknown as SqlExecutor, {
      receiptId,
      organizationId,
      locationId,
      operationId,
      operationType: "outbox.runtime",
      schemaVersion: 1,
      idempotencyKey,
      requestFingerprint: `sha256:${suffix}`,
      actorUserId: userId,
      authorizationProvenance: { capability: "transaction.outbox.replay", synthetic: true },
      entityType: "outbox_runtime_event",
      entityId: eventId,
      outcome: "committed",
    });
    await appendOutboxEvent(client as unknown as SqlExecutor, {
      eventId,
      organizationId,
      receiptId,
      aggregateType: "runtime_acceptance",
      aggregateId: suffix,
      eventType: "runtime.acceptance",
      schemaVersion: 1,
      idempotencyKey,
      payload,
    });
  });
  return { eventId, receiptId, idempotencyKey, aggregateId: suffix, payload };
}

async function readEvent(eventId: string): Promise<OutboxRow | null> {
  return withConnection(organizationId, userId, async (client) => {
    const result = await client.query<OutboxRow>("SELECT event_id,organization_id,receipt_id,state,lease_owner,lease_token,attempt_count FROM transaction_outbox WHERE event_id=$1", [eventId]);
    return result.rows[0] ?? null;
  });
}

async function forceExpired(eventId: string, errorCode: string | null = null) {
  await withConnection(organizationId, userId, async (client) => {
    await client.query("UPDATE transaction_outbox SET lease_until=now()-interval '1 second', last_error_code=$2 WHERE event_id=$1", [eventId, errorCode]);
  });
}

function deferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((res) => { resolve = res; });
  return { promise, resolve };
}

function withTimeout<T>(promise: Promise<T>, label: string, milliseconds = 5000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds)),
  ]);
}

async function forceDue(eventId: string) {
  await withConnection(organizationId, userId, async (client) => {
    await client.query("UPDATE transaction_outbox SET next_attempt_at=now() WHERE event_id=$1 AND state='retryable'", [eventId]);
  });
}

async function attemptCount(eventId: string): Promise<number> {
  return withConnection(organizationId, userId, async (client) => {
    const result = await client.query<{ count: string }>("SELECT count(*)::text AS count FROM transaction_outbox_delivery_attempts WHERE organization_id=$1 AND event_id=$2", [organizationId, eventId]);
    return Number(result.rows[0]?.count ?? 0);
  });
}

async function attemptOutcomes(eventId: string): Promise<string[]> {
  return withConnection(organizationId, userId, async (client) => {
    const result = await client.query<{ outcome: string }>("SELECT outcome FROM transaction_outbox_delivery_attempts WHERE organization_id=$1 AND event_id=$2 ORDER BY created_at,attempt_id", [organizationId, eventId]);
    return result.rows.map((row) => row.outcome);
  });
}

async function createInterruptedReceiver() {
  const { createServer } = await import("node:http");
  const effects = new Map<string, string>();
  let requests = 0;
  const server = createServer(async (request, response) => {
    requests += 1;
    const key = request.headers["idempotency-key"];
    if (typeof key !== "string") {
      response.statusCode = 400;
      response.end("missing idempotency key");
      return;
    }
    const chunks: Buffer[] = [];
    for await (const chunk of request) chunks.push(Buffer.from(chunk));
    const body = Buffer.concat(chunks).toString("utf8");
    const existing = effects.get(key);
    if (existing && existing !== body) {
      response.statusCode = 409;
      response.end("idempotency key payload conflict");
      return;
    }
    if (!existing) {
      effects.set(key, body);
      if (requests === 1) {
        // The synthetic effect is durable before the acknowledgement is interrupted.
        if (response.socket) response.socket.destroy();
        else response.destroy();
        return;
      }
    }
    response.statusCode = 200;
    response.end(existing ? "duplicate-suppressed" : "recorded");
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address();
  if (!address || typeof address === "string") throw new Error("synthetic receiver did not bind a TCP port");
  return { server, url: `http://127.0.0.1:${address.port}/effect`, effects, get requests() { return requests; } };
}

async function receiverRequest(url: string, key: string, payload: Record<string, unknown>) {
  return fetch(url, {
    method: "POST",
    headers: { "idempotency-key": key },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(5000),
  });
}

describe("Batch 09C live outbox worker and downstream acceptance", () => {
  it("serializes concurrent claims, rejects stale completion, recovers an expired lease and fences the new owner", async () => {
    const event = await createEvent("lease");
    const claims = await Promise.all(["worker-a", "worker-b"].map((workerId) => withConnection(organizationId, userId, (client) => claimOutboxBatch(client as unknown as SqlExecutor, workerId, 1, 30))));
    const winners = claims.flat().filter(Boolean) as OutboxRow[];
    expect(winners).toHaveLength(1);
    expect(winners[0]?.event_id).toBe(event.eventId);
    const initialToken = BigInt(String(winners[0]?.lease_token));
    await expect(withConnection(organizationId, userId, (client) => markOutboxDelivered(client as unknown as SqlExecutor, event.eventId, "stale-worker", leaseToken(initialToken), `attempt-stale-${event.eventId}`))).rejects.toThrow("Stale");
    await forceExpired(event.eventId);
    const recovered = await withConnection(organizationId, userId, (client) => recoverExpiredOutboxLeases(client as unknown as SqlExecutor));
    expect(recovered[0]).toMatchObject({ event_id: event.eventId, state: "retryable", lease_owner: null });
    const reclaimed = await withConnection(organizationId, userId, (client) => claimOutboxBatch(client as unknown as SqlExecutor, "worker-reclaimed", 1, 30));
    expect(reclaimed).toHaveLength(1);
    expect(reclaimed[0]?.event_id).toBe(event.eventId);
    const reclaimedToken = BigInt(String(reclaimed[0]?.lease_token));
    expect(reclaimedToken).toBeGreaterThan(initialToken);
    await expect(withConnection(organizationId, userId, (client) => markOutboxDelivered(client as unknown as SqlExecutor, event.eventId, "worker-a", leaseToken(initialToken), `attempt-stale-after-reclaim-${event.eventId}`))).rejects.toThrow("Stale");
    await withConnection(organizationId, userId, (client) => markOutboxDelivered(client as unknown as SqlExecutor, event.eventId, "worker-reclaimed", leaseToken(reclaimedToken), `attempt-delivered-${event.eventId}`));
    expect((await readEvent(event.eventId))?.state).toBe("delivered");
  }, 20000);

  it("classifies post-dispatch lease expiry as unknown and requires authorized reconciliation", async () => {
    const event = await createEvent("unknown");
    const dispatchStarted = deferred();
    const releaseDispatch = deferred();
    const workerCycle = runOutboxWorkerCycle(pool, "worker-dispatch", 1, 30, { userId, organizationId }, async () => {
      dispatchStarted.resolve();
      await releaseDispatch.promise;
      return { outcome: "unknown", errorCode: "ack_lost", maxAttempts: 3, evidence: { receiverAcknowledgement: "interrupted" } } as const;
    });
    await withTimeout(dispatchStarted.promise, "dispatch-start marker");
    await forceExpired(event.eventId);
    const recovered = await withConnection(organizationId, userId, (client) => recoverExpiredOutboxLeases(client as unknown as SqlExecutor));
    expect(recovered[0]).toMatchObject({ event_id: event.eventId, state: "unknown" });
    releaseDispatch.resolve();
    await expect(workerCycle).rejects.toThrow("Stale");
    await expect(withConnection(betaOrganizationId, betaUserId, (client) => reconcileUnknownOutbox(client as unknown as SqlExecutor, event.eventId, { organizationId: betaOrganizationId, userId: betaUserId, locationIds: ["loc_batch09b_beta"], capabilities: ["transaction.outbox.reconcile"] }, "delivered", { deliveryConfirmed: true }))).rejects.toThrow("absent");
    const reconciled = await withConnection(organizationId, userId, (client) => reconcileUnknownOutbox(client as unknown as SqlExecutor, event.eventId, { organizationId, userId, locationIds: [locationId], capabilities: ["transaction.outbox.reconcile"] }, "delivered", { deliveryConfirmed: true }));
    expect(reconciled).toMatchObject({ event_id: event.eventId, state: "delivered" });
  }, 20000);

  it("prevents duplicate event creation and supports authorized dead-letter replay", async () => {
    const event = await createEvent("dead-letter");
    const duplicate = await withConnection(organizationId, userId, (client) => appendOutboxEvent(client as unknown as SqlExecutor, {
      eventId: event.eventId,
      organizationId,
      receiptId: event.receiptId,
      aggregateType: "runtime_acceptance",
      aggregateId: event.aggregateId,
      eventType: "runtime.acceptance",
      schemaVersion: 1,
      idempotencyKey: event.idempotencyKey,
      payload: event.payload,
    }));
    expect(duplicate).toMatchObject({ event_id: event.eventId, replay_status: "accepted", replayed: true });
    await expect(withConnection(organizationId, userId, (client) => appendOutboxEvent(client as unknown as SqlExecutor, {
      eventId: event.eventId,
      organizationId,
      receiptId: event.receiptId,
      aggregateType: "runtime_acceptance",
      aggregateId: event.aggregateId,
      eventType: "runtime.acceptance",
      schemaVersion: 1,
      idempotencyKey: event.idempotencyKey,
      payload: { label: "changed-payload" },
    }))).rejects.toBeInstanceOf(OutboxPayloadConflictError);
    const claim = (await withConnection(organizationId, userId, (client) => claimOutboxBatch(client as unknown as SqlExecutor, "worker-dead-letter", 1, 30)))[0] as OutboxRow;
    expect(claim?.event_id).toBe(event.eventId);
    await withConnection(organizationId, userId, (client) => markOutboxRetryable(client as unknown as SqlExecutor, event.eventId, "worker-dead-letter", leaseToken(claim.lease_token), "synthetic-failure", 1, `attempt-dead-letter-${event.eventId}`, "retryable"));
    expect((await readEvent(event.eventId))?.state).toBe("dead_letter");
    expect(await attemptOutcomes(event.eventId)).toEqual(["dead_letter"]);
    await expect(withConnection(betaOrganizationId, betaUserId, (client) => replayDeadLetter(client as unknown as SqlExecutor, event.eventId, { organizationId: betaOrganizationId, userId: betaUserId, locationIds: ["loc_batch09b_beta"], capabilities: ["transaction.outbox.replay"] }))).rejects.toThrow("eligible");
    const replayed = await withConnection(organizationId, userId, (client) => replayDeadLetter(client as unknown as SqlExecutor, event.eventId, { organizationId, userId, locationIds: [locationId], capabilities: ["transaction.outbox.replay"] }));
    expect(replayed).toMatchObject({ event_id: event.eventId, state: "retryable" });
    const reclaimed = (await withConnection(organizationId, userId, (client) => claimOutboxBatch(client as unknown as SqlExecutor, "worker-replay", 1, 30)))[0] as OutboxRow;
    expect(reclaimed?.event_id).toBe(event.eventId);
    await withConnection(organizationId, userId, (client) => markOutboxDelivered(client as unknown as SqlExecutor, event.eventId, "worker-replay", leaseToken(reclaimed.lease_token), `attempt-replayed-${event.eventId}`));
    expect(await attemptCount(event.eventId)).toBe(2);
    expect(await attemptOutcomes(event.eventId)).toEqual(["dead_letter", "delivered"]);
  }, 20000);

  it("suppresses the first downstream acknowledgement and prevents duplicate effects with a stable key", async () => {
    const receiver = await createInterruptedReceiver();
    const event = await createEvent("downstream", { effect: "synthetic" });
    try {
      const key = `outbox-effect:${event.eventId}`;
      const cycle = await runOutboxWorkerCycle(pool, "worker-downstream", 1, 30, { userId, organizationId }, async () => {
        try {
          const response = await receiverRequest(receiver.url, key, event.payload as Record<string, unknown>);
          if (!response.ok) return { outcome: "retryable", errorCode: `receiver_${response.status}`, maxAttempts: 3 } as const;
          return { outcome: "delivered", evidence: { receiverStatus: response.status, stableIdempotencyKey: key } } as const;
        } catch (error) {
          return {
            outcome: "unknown",
            errorCode: "ack_lost",
            maxAttempts: 3,
            evidence: { receiverAcknowledgement: "interrupted", stableIdempotencyKey: key, error: error instanceof Error ? error.message : String(error) },
          } as const;
        }
      });
      expect(cycle).toMatchObject({ claimed: 1, completed: 1, outcomes: [{ eventId: event.eventId, outcome: "unknown" }] });
      expect(await attemptOutcomes(event.eventId)).toEqual(["unknown", "unknown"]);
      const retry = await receiverRequest(receiver.url, key, event.payload);
      expect(retry.status).toBe(200);
      expect(receiver.requests).toBe(2);
      const changed = await receiverRequest(receiver.url, key, { effect: "changed" });
      expect(changed.status).toBe(409);
      expect(receiver.effects.size).toBe(1);
      await withConnection(organizationId, userId, (client) => reconcileUnknownOutbox(client as unknown as SqlExecutor, event.eventId, { organizationId, userId, locationIds: [locationId], capabilities: ["transaction.outbox.reconcile"] }, "delivered", { deliveryConfirmed: true, receiverEffectCount: receiver.effects.size }));
      expect((await readEvent(event.eventId))?.state).toBe("delivered");
      expect(await attemptOutcomes(event.eventId)).toEqual(["unknown", "unknown", "delivered"]);
    } finally {
      await new Promise<void>((resolve) => receiver.server.close(() => resolve()));
    }
  }, 20000);

  it("preserves immutable attempt history across retry and delivery transitions", async () => {
    const event = await createEvent("attempt-history");
    const first = (await withConnection(organizationId, userId, (client) => claimOutboxBatch(client as unknown as SqlExecutor, "worker-attempt-a", 1, 30)))[0] as OutboxRow;
    expect(first?.event_id).toBe(event.eventId);
    await withConnection(organizationId, userId, (client) => markOutboxRetryable(client as unknown as SqlExecutor, event.eventId, "worker-attempt-a", leaseToken(first.lease_token), "temporary", 3, `attempt-retry-${event.eventId}`));
    await forceDue(event.eventId);
    const second = (await withConnection(organizationId, userId, (client) => claimOutboxBatch(client as unknown as SqlExecutor, "worker-attempt-b", 1, 30)))[0] as OutboxRow;
    expect(second?.event_id).toBe(event.eventId);
    await withConnection(organizationId, userId, (client) => markOutboxDelivered(client as unknown as SqlExecutor, event.eventId, "worker-attempt-b", leaseToken(second.lease_token), `attempt-success-${event.eventId}`));
    expect(await attemptCount(event.eventId)).toBe(2);
    expect(await attemptOutcomes(event.eventId)).toEqual(["retryable", "delivered"]);
    expect((await readEvent(event.eventId))?.state).toBe("delivered");
  }, 20000);
});
