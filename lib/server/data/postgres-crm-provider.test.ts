import { describe, expect, it } from "vitest";

import type { RequestContext } from "@/lib/platform/data";

import {
  PostgresCRMSession,
  type QueryResult,
  type SqlExecutor,
} from "./postgres-crm-provider";

const now = new Date("2026-08-23T12:00:00.000Z");
const context: RequestContext = {
  actorId: "usr_salesperson",
  organizationId: "org_dealerflow",
  locationId: "loc_main",
  correlationId: "req_123",
};

class QueueDatabase implements SqlExecutor {
  readonly calls: Array<{ text: string; values?: readonly unknown[] }> = [];
  private readonly results: Array<QueryResult<Record<string, unknown>>>;

  constructor(...results: Array<QueryResult<Record<string, unknown>>>) {
    this.results = results;
  }

  async query<Row extends Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<Row>> {
    this.calls.push({ text, values });
    return (this.results.shift() ?? { rows: [] }) as QueryResult<Row>;
  }
}

function customerRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "cus_jordan",
    organization_id: "org_dealerflow",
    location_id: "loc_main",
    display_name: "Jordan Lee",
    first_name: "Jordan",
    last_name: "Lee",
    email: "jordan@example.com",
    phone: "+12075550184",
    status: "active",
    created_at: now,
    created_by: "usr_salesperson",
    updated_at: now,
    updated_by: "usr_salesperson",
    ...overrides,
  };
}

function leadRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "led_website",
    organization_id: "org_dealerflow",
    location_id: "loc_main",
    customer_id: "cus_jordan",
    assigned_user_id: "usr_salesperson",
    source: "Dealer Website",
    source_detail: "CR-V landing page",
    stage: "new",
    status: "open",
    idempotency_key: "web:123",
    created_at: now,
    created_by: "usr_salesperson",
    updated_at: now,
    updated_by: "usr_salesperson",
    ...overrides,
  };
}

describe("PostgresCRMSession", () => {
  it("serializes an idempotency key within the current transaction", async () => {
    const database = new QueueDatabase({ rows: [] });
    const session = new PostgresCRMSession(database);
    await session.acquireIdempotencyLock(
      { organizationId: "org_dealerflow" },
      "website:123",
    );
    expect(database.calls[0]?.text).toContain("pg_advisory_xact_lock");
    expect(database.calls[0]?.values).toEqual(["org_dealerflow:website:123"]);
  });

  it("persists a lead receipt through the current transaction executor", async () => {
    const database = new QueueDatabase(
      { rows: [] },
      { rows: [] },
      { rows: [{ receipt_id: "rcpt_lir_1" }] },
    );
    const session = new PostgresCRMSession(database);

    await session.persistTransactionReceipt({
      receiptId: "rcpt_lir_1",
      organizationId: "org_dealerflow",
      locationId: "loc_main",
      operationId: "lead-intake:lir_1",
      idempotencyKey: "website:123",
      requestFingerprint: "sha256:fingerprint",
      actorUserId: "usr_salesperson",
      authorizationProvenance: {
        actorUserId: "usr_salesperson",
        capabilities: ["lead.create"],
      },
      entityId: "lir_1",
    });

    expect(database.calls).toHaveLength(3);
    expect(database.calls[0]?.text).toContain("pg_advisory_xact_lock");
    expect(database.calls[1]?.text).toContain("transaction_receipts");
    expect(database.calls[2]?.text).toContain("INSERT INTO transaction_receipts");
    expect(database.calls.slice(1).every((call) => call.values?.includes("org_dealerflow"))).toBe(true);
  });

  it("always scopes direct record reads by organization", async () => {
    const database = new QueueDatabase({ rows: [customerRow()] });
    const session = new PostgresCRMSession(database);

    const customer = await session.getCustomer(
      { organizationId: "org_dealerflow" },
      "cus_jordan",
    );

    expect(customer?.id).toBe("cus_jordan");
    expect(database.calls[0]?.text).toContain("organization_id = $1");
    expect(database.calls[0]?.values).toEqual([
      "org_dealerflow",
      "cus_jordan",
    ]);
  });

  it("fails closed when contact identifiers resolve to multiple customers", async () => {
    const database = new QueueDatabase({
      rows: [customerRow(), customerRow({ id: "cus_conflict" })],
    });
    const session = new PostgresCRMSession(database);

    await expect(
      session.findCustomerByIdentity({
        organizationId: "org_dealerflow",
        normalizedEmail: "jordan@example.com",
        normalizedPhone: "+12075550184",
      }),
    ).rejects.toThrow("multiple records");
  });

  it("writes a customer and immutable audit event through one executor", async () => {
    const database = new QueueDatabase({ rows: [customerRow()] }, { rows: [] });
    const session = new PostgresCRMSession(database);

    const customer = await session.createCustomer(context, {
      id: "cus_jordan",
      organizationId: "org_dealerflow",
      locationId: "loc_main",
      displayName: "Jordan Lee",
      email: "jordan@example.com",
      normalizedEmail: "jordan@example.com",
    });

    expect(customer.createdBy).toBe("usr_salesperson");
    expect(database.calls).toHaveLength(2);
    expect(database.calls[1]?.text).toContain("INSERT INTO audit_logs");
    expect(database.calls[1]?.values).toContain("req_123");
  });

  it("rejects cross-tenant writes before issuing SQL", async () => {
    const database = new QueueDatabase();
    const session = new PostgresCRMSession(database);

    await expect(
      session.createLead(context, {
        id: "led_other",
        organizationId: "org_other",
        customerId: "cus_other",
        source: "Import",
        stage: "new",
        idempotencyKey: "import:1",
      }),
    ).rejects.toThrow("organization do not match");
    expect(database.calls).toHaveLength(0);
  });

  it("maps lead metadata and applies cursor pagination", async () => {
    const database = new QueueDatabase({
      rows: [leadRow(), leadRow({ id: "led_second" })],
    });
    const session = new PostgresCRMSession(database);

    const result = await session.listLeads({
      organizationId: "org_dealerflow",
      limit: 1,
    });

    expect(result.records).toHaveLength(1);
    expect(result.records[0]?.idempotencyKey).toBe("web:123");
    expect(result.nextCursor).toBe("led_website");
    expect(database.calls[0]?.text).toContain("status::text = $6");
    expect(database.calls[0]?.text).not.toContain("status = $6");
  });

  it("resolves a unique canonical inventory vehicle by VIN", async () => {
    const database = new QueueDatabase({ rows: [{ vehicle_id: "veh_crv", inventory_unit_id: "inv_crv", year: 2026, make: "Honda", model: "CR-V", trim: "Touring", method: "vin" }] });
    const result = await new PostgresCRMSession(database).resolveVehicle({ organizationId: "org_dealerflow", locationId: "loc_main" }, { vin: "1HGCM82633A004352" });
    expect(result).toMatchObject({ vehicleId: "veh_crv", inventoryUnitId: "inv_crv", method: "vin", resolved: true });
    expect(database.calls[0]?.values?.slice(0, 2)).toEqual(["org_dealerflow", "loc_main"]);
  });

  it("does not fabricate a relationship when vehicle matching is ambiguous", async () => {
    const matches = ["veh_one", "veh_two"].map((vehicle_id) => ({ vehicle_id, inventory_unit_id: null, year: 2026, make: "Honda", model: "CR-V", trim: "Touring", method: "exact-description" }));
    const result = await new PostgresCRMSession(new QueueDatabase({ rows: matches })).resolveVehicle({ organizationId: "org_dealerflow", locationId: "loc_main" }, { year: 2026, make: "Honda", model: "CR-V", trim: "Touring" });
    expect(result).toEqual({ label: "2026 Honda CR-V Touring", resolved: false });
  });
});
