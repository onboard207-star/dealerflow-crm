import { Pool } from "pg";
import { afterAll, describe, expect, it } from "vitest";

import { LeadIntakeIntegrityError, LeadIntakeService, type LeadIntakeRequest } from "@/lib/application/leads";
import type { AuthorizationActor } from "@/lib/platform/auth";
import { PostgresCRMDataProvider } from "@/lib/server/data/postgres-crm-provider";
import { reconcileReceipt } from "@/lib/server/database/transaction-receipts";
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

type FaultMode = "before-commit" | "suppress-commit-ack";

class FaultInjectingPool {
  readonly releaseReasons: unknown[] = [];

  constructor(private readonly base: Pool, private readonly mode: FaultMode) {}

  async connect() {
    const client = await this.base.connect();
    return new FaultInjectingClient(client, this.mode, this.releaseReasons);
  }
}

class FaultInjectingClient {
  constructor(private readonly client: any, private readonly mode: FaultMode, private readonly releaseReasons: unknown[]) {}

  query(text: string, values?: readonly unknown[]) {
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
      stream.destroy(new Error("synthetic connection interruption before COMMIT"));
      throw new Error("synthetic connection interruption before COMMIT");
    }

    let serverResponseObserved = false;
    const acknowledgementSuppressed = new Promise<void>((resolve, reject) => {
      const onData = () => {
        serverResponseObserved = true;
        stream.removeListener("error", onError);
        stream.destroy(new Error("synthetic commit acknowledgement suppression"));
        resolve();
      };
      const onError = (error: Error) => {
        stream.removeListener("data", onData);
        reject(error);
      };
      stream.prependOnceListener("data", onData);
      stream.once("error", onError);
    });

    const commitPromise = this.client.query("COMMIT");
    void commitPromise.catch(() => undefined);
    await withTimeout(acknowledgementSuppressed, "commit acknowledgement suppression");
    if (!serverResponseObserved) throw new Error("server commit response was not observed before acknowledgement suppression");
    throw new Error("synthetic commit acknowledgement suppressed after server-side commit");
  }
}

function withTimeout<T>(promise: Promise<T>, label: string, milliseconds = 5000): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => setTimeout(() => reject(new Error(`${label} timed out`)), milliseconds)),
  ]);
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

async function countsFor(key: string) {
  const client = await withTimeout(pool.connect(), "fresh verification connection");
  try {
    const result = await client.query<{
      customers: number;
      leads: number;
      tasks: number;
      appointments: number;
      intakes: number;
      audits: number;
      receipts: number;
    }>(
      `SELECT
         (SELECT count(*)::int FROM customers WHERE organization_id=$1 AND normalized_email=$2) AS customers,
         (SELECT count(*)::int FROM leads WHERE organization_id=$1 AND idempotency_key=$3) AS leads,
         (SELECT count(*)::int FROM tasks WHERE organization_id=$1 AND idempotency_key=$4) AS tasks,
         (SELECT count(*)::int FROM appointments WHERE organization_id=$1 AND idempotency_key=$5) AS appointments,
         (SELECT count(*)::int FROM lead_intake_records WHERE organization_id=$1 AND idempotency_key=$3) AS intakes,
         (SELECT count(*)::int FROM audit_logs WHERE organization_id=$1 AND correlation_id=$6) AS audits,
         (SELECT count(*)::int FROM transaction_receipts WHERE organization_id=$1 AND idempotency_key=$3) AS receipts`,
      [organizationId, `${key}@example.invalid`, key, `${key}:follow-up`, `${key}:appointment`, `corr_${key}`],
    );
    return result.rows[0];
  } finally {
    client.release();
  }
}

async function receiptFor(key: string) {
  const client = await withTimeout(pool.connect(), "fresh receipt reconciliation connection");
  try {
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
      [organizationId, key],
    );
    return result.rows[0] ?? null;
  } finally {
    client.release();
  }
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
  it("rolls back the actual lead intake when the connection is interrupted before COMMIT", async () => {
    const key = `transport-before-${Date.now()}`;
    const service = new LeadIntakeService(providerFor("before-commit"));

    await expect(service.intake(requestFor(key))).rejects.toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.releaseReasons[0]).toBeInstanceOf(TransactionCommitUnknownError);
    const counts = await countsFor(key);
    expect(counts).toEqual({ customers: 0, leads: 0, tasks: 0, appointments: 0, intakes: 0, audits: 0, receipts: 0 });
  }, 15000);

  it("classifies a suppressed COMMIT acknowledgement as unknown and reconciles the durable lead intake", async () => {
    const key = `transport-ack-${Date.now()}`;
    const request = requestFor(key);
    const service = new LeadIntakeService(providerFor("suppress-commit-ack"));

    await expect(service.intake(request)).rejects.toBeInstanceOf(TransactionCommitUnknownError);
    expect(lastFaultPool?.releaseReasons[0]).toBeInstanceOf(TransactionCommitUnknownError);
    const committed = await countsFor(key);
    expect(committed?.customers).toBe(1);
    expect(committed?.leads).toBe(1);
    expect(committed?.tasks).toBe(1);
    expect(committed?.appointments).toBe(1);
    expect(committed?.intakes).toBe(1);
    expect(committed?.receipts).toBe(1);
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
    const client = await withTimeout(pool.connect(), "reconciliation connection");
    try {
      await client.query("SELECT set_config('app.organization_id',$1,true), set_config('app.user_id',$2,true)", [organizationId, userId]);
      await expect(reconcileReceipt(client, { userId, organizationId, locationIds: [locationId], capabilities: [] }, "missing-operation", {})).rejects.toThrow("capability");
      await expect(reconcileReceipt(client, { userId, organizationId: "org_batch09b_beta", locationIds: ["loc_batch09b_beta"], capabilities: ["transaction.receipt.reconcile"] }, "missing-operation", {})).rejects.toThrow("absent");
    } finally {
      client.release();
    }
  }, 10000);
});
