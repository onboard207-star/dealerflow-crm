import { describe, expect, it } from "vitest";

import { deriveCustomerLifecycle, type CustomerLifecycleSignal } from "./lifecycle-intelligence";

const signal = (kind: CustomerLifecycleSignal["kind"], status: string, id: string = kind, occurredAt = "2026-12-01T12:00:00.000Z"): CustomerLifecycleSignal => ({
  id, kind, status, occurredAt, organizationId: "org_demo", customerId: "cus_demo",
});

describe("Customer 360 lifecycle intelligence", () => {
  it("projects sold ownership, active service and repurchase eligibility from committed signals", () => {
    const result = deriveCustomerLifecycle({
      organizationId: "org_demo", customerId: "cus_demo", sold: true, deliveryStatus: "completed", buyingCycleCount: 2,
      signals: [signal("delivery", "completed"), signal("ownership", "active", "ownership-1"), signal("service", "active", "service-1"), signal("repurchase", "eligible", "repurchase-1")],
    });
    expect(result).toMatchObject({ stage: "service", buyingCycleCount: 2, sold: true, serviceActive: true, repurchaseEligible: true });
  });

  it("keeps retention and repurchase projections deterministic", () => {
    const result = deriveCustomerLifecycle({ organizationId: "org_demo", customerId: "cus_demo", leadStatus: "working", signals: [signal("retention", "at-risk", "retention-1")] });
    expect(result).toMatchObject({ stage: "retained", activeBuyingCycle: true, retentionRisk: true, sold: false });
  });

  it("rejects cross-tenant or cross-customer lifecycle evidence", () => {
    expect(() => deriveCustomerLifecycle({ organizationId: "org_demo", customerId: "cus_demo", signals: [{ ...signal("lead", "open"), organizationId: "org_other" }] })).toThrow("tenant");
  });
});
