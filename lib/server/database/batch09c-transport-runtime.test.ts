import { Pool, type PoolClient } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { LeadIntakeIntegrityError, LeadIntakeService, type LeadIntakeRequest } from "@/lib/application/leads";
import type { AuthorizationActor } from "@/lib/platform/auth";
import type { SqlExecutor } from "@/lib/server/data";
import { PostgresCRMDataProvider } from "@/lib/server/data/postgres-crm-provider";
import { createReceipt, reconcileReceipt } from "@/lib/server/database/transaction-receipts";
import { TransactionCommitUnknownError } from "@/lib/server/database/tenant-transaction";

const authorized = process.env.CI === "true"
  && process.env.POSTGRES_RUNTIME_ACCEPTANCE === "1"
  && process.env.PGHOST === "127.0.0.1"
  && process.env.PGDATABASE === "dealerflow_test"
  && process.env.DATABASE_URL?.includes("@127.0.0.1:");

if (!authorized) throw new Error("transport fault acceptance requires the authorized disposable CI PostgreSQL target");
if (process.env.PGBOOTSTRAP_PASSWORD || process.env.PGMIGRATION_PASSWORD || process.env.PGPASSWORD) {
  throw new Error("transport fault acceptance cannot receive privileged credentials");
}

const organizationId = "org_batch09b_alpha";
const locationId = "loc_batch09b_alpha";
const userId = "usr_batch09b_alpha";
const pool = new Pool({ connectionString: process.env.DATABASE_URL, max: 6, connectionTimeoutMillis: 5000, statement_timeout: 5000 });
const actor: AuthorizationActor = {
  userId,
  memberships: [{
    organizationId,
    locationIds: [locationId],
    capabilities: ["lead.create", "lead.read", "customer.read", "customer.create", "task.create", "appointment.create"],
  }],
};

afterAll(async () => pool.end());

type FaultMode = "before-commit" | "confirmed-rollback" | "suppress-commit-ack";
type FaultWitness = {
  mode: FaultMode;
  commitSent: boolean;
  serverCommitConfirmed: boolean;
  acknowledgementDelivered: boolean;
  operationFailureInjected: boolean;
  rollbackAttempted: boolean;
  rollbackConfirmed: boolean;
};

class FaultInjectingPool {
  readonly releaseReasons: unknown[] = [];
  readonly witnesses: FaultWitness[] = [];

  constructor(private readonly base: Pool, private readonly mode: FaultMode) {}

  async connect() {
    const client = await this.base.connect();
    return new FaultInjectingClient(client, this.mode, this.releaseReasons, this.witnesses);
  }
}

class FaultInjectingClient {
  constructor(
    private readonly client: any,
    private readonly mode: FaultMode,
    private readonly releaseReasons: unknown[],
    private readonly witnesses: FaultWitness[],
  ) {
    this.witness = {
      mode,
      commitSent: false,
      serverCommitConfirmed: false,
      acknowledgementDelivered: false,
      operationFailureInjected: false,
      rollbackAttempted: false,
      rollbackConfirmed: false,
    };
    witnesses.push(this.witness);
  }

  private readonly witness: FaultWitness;

  query(text: string, values?: readonly unknown[]) {
    const normalized = text.trim().toUpperCase();
    if (normalized === "ROLLBACK") {
      this.witness.rollbackAttempted = true;
      return Promise.resolve(this.client.query(text, values)).then((result: unknown) => {
        this.witness.rollbackConfirmed = true;
        return result;
      });
    }
    if (this.mode === "confirmed-rollback" && normalized.includes("INSERT INTO LEAD_INTAKE_RECORDS")) {
      this.witness.operationFailureInjected = true;
      throw new Error("synthetic lead-intake failure before COMMIT");
    }
    if (text.trim().toUpperCase() === "COMMIT") return this.commitWithFault();
    return this.client.query(text, values);
  }

  release(error?: Error) {
    this.releaseReasons.push(error);
    this.client.release(error);
  }

  private async commitWithFault(): Promise<never> {
    const stream = this.client.connection?.stream;
    if (!stream || typeof stream.destroy !== "function") throw new Error("pg transport stream is unavailable");

    if (this.mode === "before-commit") {
      // Interrupt the physical connection without emitting a second synthetic
      // stream error. node-postgres owns its connection error listener; the
      // transaction wrapper receives the rejected operation and classifies it.
      stream.destroy();
      throw new Error("synthetic connection interruption before COMMIT");
    }

    this.witness.commitSent = true;
    const acknowledgementSuppressed = new Promise<void>((resolve, reject) => {
      let buffer = Buffer.alloc(0);
      const cleanup = () => {
        stream.removeListener("data", onData);
        stream.removeListener("error", onError);
        stream.removeListener("end", onEnd);
      };
      const onData = (chunk: Buffer) => {
        buffer = Buffer.concat([buffer, Buffer.from(chunk)]);
        while (buffer.length >= 5) {
          const messageLength = buffer.readInt32BE(1);
          if (messageLength < 4) {
            cleanup();
            reject(new Error("invalid PostgreSQL protocol frame while waiting for COMMIT"));
            return;
          }
          const frameLength = 1 + messageLength;
          if (buffer.length < frameLength) return;
          const messageType = String.fromCharCode(buffer[0]!);
          const payload = buffer.subarray(5, frameLength);
          buffer = buffer.subarray(frameLength);
          if (messageType === "C" && payload.subarray(0, -1).toString("utf8") === "COMMIT") {
            this.witness.serverCommitConfirmed = true;
            cleanup();
            // The COMMIT completion frame has already proven the server-side
            // commit. Close the socket without emitting a second unhandled
            // stream error; the wrapper receives the explicit unknown-outcome
            // error below while the underlying COMMIT rejection is caught.
            stream.destroy();
            resolve();
            return;
          }
        }
      };
      const onError = (error: Error) => {
        cleanup();
        reject(error);
      };
      const onEnd = () => {
        cleanup();
        reject(new Error("PostgreSQL connection ended before COMMIT confirmation"));
      };
      stream.prependListener("data", onData);
      stream.once("error", onError);
      stream.once("end", onEnd);
    });

    const commitPromise = this.client.query("COMMIT");
    const commitSettled = commitPromise.then(
      () => undefined,
      () => undefined,
    );
    await withTimeout(acknowledgementSuppressed, "commit acknowledgement suppression");
    if (!this.witness.serverCommitConfirmed) throw new Error("server COMMIT completion was not observed before acknowledgement suppression");
    // Do not release a client while node-postgres still has COMMIT in
    // activeQuery/queryQueue. Waiting for settlement keeps the intentionally
    // interrupted connection lifecycle deterministic before the wrapper marks
    // the outcome unknown and discards the client.
    await withTimeout(commitSettled, "COMMIT query settlement");
    // The underlying rejection is intentionally observed above but is not
    // copied into evidence; the wrapper's typed unknown-outcome error is the
    // sanitized contract exposed to the acceptance report.
    throw new Error("synthetic commit acknowledgement suppressed after server-side commit");
  }
}

function withTimeout<T>(promise: Promise<T>, label: string, milliseconds = 5000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds);
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (error) => {
        clearTimeout(timer);
        reject(error);
      },
    );
  });
}

async function withTenantObserver<Result>(
  organization = organizationId,
  user = userId,
  operation: (client: PoolClient) => Promise<Result>,
): Promise<Result> {
  const client = await withTimeout(pool.connect(), "fresh observer connection");
  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.organization_id',$1,true), set_config('app.user_id',$2,true)",
      [organization, user],
    );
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

function requestFor(key: string, message = "Please contact this synthetic lead."): LeadIntakeRequest {
  const receivedAt = new Date().toISOString();
  return {
    organizationId,
    locationId,
    actor,
    correlationId: `corr_${key}`,
    idempotencyKey: key,
    source: "Batch 09C transport acceptance",
    sourceDetail: "synthetic transport fault scenario",
    preferredContactMethod: "email",
    message,
    receivedAt,
    appointmentRequest: {
      startsAt: "2030-01-02T14:00:00.000Z",
      endsAt: "2030-01-02T14:30:00.000Z",
      timezone: "UTC",
      notes: "Synthetic acceptance appointment",
    },
    customer: {
      displayName: `Transport Acceptance ${key}`,
      firstName: "Transport",
      lastName: "Acceptance",
      email: `${key}@example.invalid`,
    },
  };
}

async function countsFor(key: string, organization = organizationId) {
  return withTenantObserver(organization, userId, async (client) => {
    const result = await client.query<{
      customers: number;
      leads: number;
      tasks: number;
      appointments: number;
      intakes: number;
      audits: number;
      receipts: number;
      outbox: number;
    }>(
      `SELECT
         (SELECT count(*)::int FROM customers WHERE organization_id=$1 AND normalized_email=$2) AS customers,
         (SELECT count(*)::int FROM leads WHERE organization_id=$1 AND idempotency_key=$3) AS leads,
         (SELECT count(*)::int FROM tasks WHERE organization_id=$1 AND idempotency_key=$4) AS tasks,
         (SELECT count(*)::int FROM appointments WHERE organization_id=$1 AND idempotency_key=$5) AS appointments,
         (SELECT count(*)::int FROM lead_intake_records WHERE organization_id=$1 AND idempotency_key=$3) AS intakes,
         (SELECT count(*)::int FROM audit_logs WHERE organization_id=$1 AND correlation_id=$6) AS audits,
         (SELECT count(*)::int FROM transaction_receipts WHERE organization_id=$1 AND idempotency_key=$3) AS receipts,
         (SELECT count(*)::int FROM transaction_outbox WHERE organization_id=$1 AND idempotency_key=$3) AS outbox`,
      [organization, `${key}@example.invalid`, key, `${key}:follow-up`, `${key}:appointment`, `corr_${key}`],
    );
    return result.rows[0];
  });
}

async function receiptFor(key: string, organization = organizationId) {
  return withTenantObserver(organization, userId, async (client) => {
    const result = await client.query<{
      organization_id: string;
      location_id: string;
      operation_id: string;
      idempotency_key: string;
      request_fingerprint: string;
      actor_user_id: string;
      entity_id: string;
    }>(
      `SELECT organization_id, location_id, operation_id, idempotency_key,
              request_fingerprint, actor_user_id, entity_id
         FROM transaction_receipts
        WHERE organization_id=$1 AND idempotency_key=$2
        LIMIT 1`,
      [organization, key],
    );
    return result.rows[0] ?? null;
  });
}

async function seedUnknownReceipt(organization: string, location: string, user: string, key: string) {
  const operationId = `seed:${key}`;
  await withTenantObserver(organization, user, (client) => createReceipt(client as unknown as SqlExecutor, {
    receiptId: `rcpt_${key}`,
    organizationId: organization,
    locationId: location,
    operationId,
    operationType: "transport.reconciliation",
    schemaVersion: 1,
    idempotencyKey: key,
    requestFingerprint: `sha256:${"a".repeat(64)}`,
    actorUserId: user,
    authorizationProvenance: { capability: "transaction.receipt.reconcile", synthetic: true },
    entityType: "transport_acceptance",
    entityId: key,
    outcome: "unknown",
  }));
  return { operationId };
}

async function waitForDurableCount(key: string, predicate: (counts: Awaited<ReturnType<typeof countsFor>>) => boolean) {
  const deadline = Date.now() + 5000;
  let latest = await countsFor(key);
  while (!predicate(latest) && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
    latest = await countsFor(key);
  }
  return latest;
}

let lastFaultPool: FaultInjectingPool | undefined;

function providerFor(mode?: FaultMode) {
  if (mode) {
    const transactionPool = new FaultInjectingPool(pool, mode);
    lastFaultPool = transactionPool;
    return new PostgresCRMDataProvider(transactionPool as unknown as Pool, { userId, organizationId });
  }
  lastFaultPool = undefined;
  const transactionPool = pool;
  return new PostgresCRMDataProvider(transactionPool as unknown as Pool, { userId, organizationId });
}

describe("Batch 09C real application transport fault acceptance", () => {
  it("distinguishes a confirmed pre-COMMIT rollback from an interrupted connection and confirms no durable lead-intake writes", async () => {
    const key = `transport-before-${Date.now()}`;
    const service = new LeadIntakeService(providerFor("before-commit"));

    await expect(service.intake(requestFor(key))).rejects.toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.releaseReasons[0]).toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.witnesses[0]).toMatchObject({ mode: "before-commit", commitSent: false, serverCommitConfirmed: false, acknowledgementDelivered: false, rollbackAttempted: false, rollbackConfirmed: false });
    const counts = await countsFor(key);
    expect(counts).toEqual({ customers: 0, leads: 0, tasks: 0, appointments: 0, intakes: 0, audits: 0, receipts: 0, outbox: 0 });

    const rollbackKey = `transport-rollback-${Date.now()}`;
    const rollbackPool = providerFor("confirmed-rollback");
    await expect(new LeadIntakeService(rollbackPool).intake(requestFor(rollbackKey))).rejects.not.toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.witnesses[0]).toMatchObject({ mode: "confirmed-rollback", commitSent: false, serverCommitConfirmed: false, acknowledgementDelivered: false, operationFailureInjected: true, rollbackAttempted: true, rollbackConfirmed: true });
    expect(await countsFor(rollbackKey)).toEqual({ customers: 0, leads: 0, tasks: 0, appointments: 0, intakes: 0, audits: 0, receipts: 0, outbox: 0 });
  }, 15000);

  it("classifies a suppressed COMMIT acknowledgement as unknown and reconciles the durable lead intake", async () => {
    const key = `transport-ack-${Date.now()}`;
    const request = requestFor(key);
    const service = new LeadIntakeService(providerFor("suppress-commit-ack"));

    await expect(service.intake(request)).rejects.toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.releaseReasons[0]).toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.witnesses[0]).toEqual({
      mode: "suppress-commit-ack",
      commitSent: true,
      serverCommitConfirmed: true,
      acknowledgementDelivered: false,
      operationFailureInjected: false,
      rollbackAttempted: false,
      rollbackConfirmed: false,
    });
    const committed = await waitForDurableCount(key, (counts) => counts.receipts === 1);
    expect(committed?.customers).toBe(1);
    expect(committed?.leads).toBe(1);
    expect(committed?.tasks).toBe(1);
    expect(committed?.appointments).toBe(1);
    expect(committed?.intakes).toBe(1);
    expect(committed?.receipts).toBe(1);
    expect(committed?.outbox).toBe(1);
    expect(committed?.audits).toBeGreaterThanOrEqual(5);
    const receipt = await receiptFor(key);
    expect(receipt).toMatchObject({
      organization_id: organizationId,
      location_id: locationId,
      idempotency_key: key,
      actor_user_id: userId,
    });
    expect(receipt?.operation_id).toMatch(/^lead-intake:/);
    expect(receipt?.request_fingerprint).toMatch(/^sha256:[a-f0-9]{64}$/);
    expect(receipt?.entity_id).toMatch(/^lir_/);

    const replayResult = await new LeadIntakeService(providerFor()).intake(request);
    expect(replayResult.intakeCreated).toBe(false);
    expect(await countsFor(key)).toEqual(committed);

    await expect(new LeadIntakeService(providerFor()).intake({ ...request, message: "changed synthetic payload" }))
      .rejects.toBeInstanceOf(LeadIntakeIntegrityError);
    expect(await countsFor(key)).toEqual(committed);
  }, 20000);

  it("rejects unauthorized and cross-tenant receipt reconciliation on a restricted connection", async () => {
    const key = `transport-reconcile-${Date.now()}`;
    const receipt = await seedUnknownReceipt(organizationId, locationId, userId, key);
    expect(receipt.operationId).toBe(`seed:${key}`);
    await withTenantObserver(organizationId, userId, async (client) => {
      await expect(reconcileReceipt(client, { userId, organizationId, locationIds: [locationId], capabilities: [] }, receipt.operationId, {})).rejects.toThrow("capability");
    });
    const foreign = await seedUnknownReceipt("org_batch09b_beta", "loc_batch09b_beta", "usr_batch09b_beta", `${key}-foreign`);
    await withTenantObserver(organizationId, userId, async (client) => {
      await expect(reconcileReceipt(client, { userId, organizationId, locationIds: [locationId], capabilities: ["transaction.receipt.reconcile"] }, foreign.operationId, {})).rejects.toThrow("absent");
    });
    const secondary = await seedUnknownReceipt(organizationId, "loc_batch09b_alpha_secondary", userId, `${key}-secondary`);
    await withTenantObserver(organizationId, userId, async (client) => {
      await expect(reconcileReceipt(client, { userId, organizationId, locationIds: [locationId], capabilities: ["transaction.receipt.reconcile"] }, secondary.operationId, {})).rejects.toThrow("absent");
    });
    expect(foreign.operationId).toBe(`seed:${key}-foreign`);
  }, 10000);
});
