import { describe, expect, it } from "vitest";

import { buildMastermindSoldCustomerEnrollmentIntent } from "./connector-platform";
import { planMastermindSynchronization, reconcileMastermindIdentity, SyntheticMastermindConnector } from "./mastermind-internal";

const intent = buildMastermindSoldCustomerEnrollmentIntent({ provider: "mastermind", organizationId: "org_demo", locationId: "loc_main", customerId: "cus_demo", deliveryId: "del_1", ownershipVersion: "v1", requestedAt: "2026-12-22T12:00:00.000Z" });

describe("internal Mastermind synchronization contract", () => {
  it("plans canonical customer and ownership records without external activation", async () => {
    const plan = planMastermindSynchronization({ organizationId: "org_demo", locationId: "loc_main", customerId: "cus_demo", displayName: "Synthetic Customer", ownershipVersion: "v1", observedAt: "2026-12-22T12:00:00.000Z" }, undefined, intent, [{ id: "own_1", organizationId: "org_demo", customerId: "cus_demo", vehicleId: "veh_1", occurredAt: "2026-12-22T12:01:00.000Z", status: "current" }]);
    expect(plan.records.map((record) => record.objectType)).toEqual(["customer", "vehicle_ownership"]);
    const connector = new SyntheticMastermindConnector();
    expect(await connector.push({ organizationId: "org_demo", integrationId: "synthetic-mastermind", correlationId: "corr_1" }, {}, plan.records)).toMatchObject({ created: 2, skipped: 0 });
    expect(await connector.push({ organizationId: "org_demo", integrationId: "synthetic-mastermind", correlationId: "corr_2" }, {}, plan.records)).toMatchObject({ created: 0, skipped: 2 });
  });

  it("rejects cross-tenant ownership and identity reconciliation", () => {
    expect(() => planMastermindSynchronization({ organizationId: "org_demo", locationId: "loc_main", customerId: "cus_demo", displayName: "Synthetic Customer", ownershipVersion: "v1", observedAt: "2026-12-22T12:00:00.000Z" }, undefined, intent, [{ id: "own_other", organizationId: "org_other", customerId: "cus_demo", vehicleId: "veh_1", occurredAt: "2026-12-22T12:01:00.000Z", status: "current" }])).toThrow("scope");
    expect(() => reconcileMastermindIdentity({ organizationId: "org_demo", customerId: "cus_demo", ownershipVersion: "v1" }, { provider: "mastermind", organizationId: "org_other", customerId: "cus_demo", externalCustomerId: "mm_1", ownershipVersion: "v1", observedAt: "2026-12-22T12:00:00.000Z" })).toThrow("boundary");
    expect(reconcileMastermindIdentity({ organizationId: "org_demo", customerId: "cus_demo", ownershipVersion: "v1" }, { provider: "mastermind", organizationId: "org_demo", customerId: "cus_demo", externalCustomerId: "mm_1", ownershipVersion: "v1", observedAt: "2026-12-22T12:00:00.000Z" })).toBe("unchanged");
  });
});
