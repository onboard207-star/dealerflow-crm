/**
 * Deterministic Customer 360 lifecycle projection.
 *
 * This module is deliberately persistence-neutral: callers provide only
 * tenant-scoped committed signals already authorized by the workspace reader.
 * It does not create a second customer or workflow store and never treats an
 * illustrative projection as a predictive score.
 */
export type CustomerLifecycleStage =
  | "prospect"
  | "engaged"
  | "appointment"
  | "showroom"
  | "negotiation"
  | "sold"
  | "ownership"
  | "service"
  | "retained"
  | "repurchase";

export type CustomerLifecycleSignalKind =
  | "lead"
  | "communication"
  | "appointment"
  | "showroom"
  | "deal"
  | "delivery"
  | "ownership"
  | "service"
  | "retention"
  | "repurchase";

export interface CustomerLifecycleSignal {
  readonly id: string;
  readonly organizationId: string;
  readonly customerId: string;
  readonly kind: CustomerLifecycleSignalKind;
  readonly occurredAt: string;
  readonly status?: string;
}

export interface CustomerLifecycleProjection {
  readonly stage: CustomerLifecycleStage;
  readonly buyingCycleCount: number;
  readonly activeBuyingCycle: boolean;
  readonly sold: boolean;
  readonly serviceActive: boolean;
  readonly retentionRisk: boolean;
  readonly repurchaseEligible: boolean;
  readonly lastActivityAt?: string;
}

export interface CustomerLifecycleInput {
  readonly organizationId: string;
  readonly customerId: string;
  readonly leadStatus?: string;
  readonly dealStatus?: string;
  readonly deliveryStatus?: string;
  readonly buyingCycleCount?: number;
  readonly sold?: boolean;
  readonly signals: readonly CustomerLifecycleSignal[];
}

const stageOrder: readonly CustomerLifecycleSignalKind[] = [
  "repurchase", "service", "retention", "ownership", "delivery", "deal", "showroom", "appointment", "communication", "lead",
];

function assertSignalScope(input: CustomerLifecycleInput): void {
  for (const signal of input.signals) {
    if (signal.organizationId !== input.organizationId || signal.customerId !== input.customerId) {
      throw new Error("Customer lifecycle signal is outside the authorized tenant and customer scope.");
    }
    if (!signal.id.trim() || Number.isNaN(Date.parse(signal.occurredAt))) {
      throw new Error("Customer lifecycle signal must have a stable id and valid timestamp.");
    }
  }
}

function fallbackStage(input: CustomerLifecycleInput): CustomerLifecycleStage {
  if (input.deliveryStatus === "completed" || input.dealStatus === "delivered" || input.sold) return "sold";
  if (input.dealStatus === "approved" || input.dealStatus === "contracted" || input.dealStatus === "pending-approval") return "negotiation";
  if (input.leadStatus === "qualified") return "engaged";
  if (input.leadStatus === "working" || input.leadStatus === "open") return "engaged";
  return "prospect";
}

/** Derives lifecycle state from committed, tenant-scoped signals only. */
export function deriveCustomerLifecycle(input: CustomerLifecycleInput): CustomerLifecycleProjection {
  assertSignalScope(input);
  const signals = [...input.signals].sort((a, b) => {
    const byDate = Date.parse(b.occurredAt) - Date.parse(a.occurredAt);
    return byDate || b.id.localeCompare(a.id);
  });
  const sold = input.sold === true
    || input.deliveryStatus === "completed"
    || input.dealStatus === "delivered"
    || signals.some((signal) => (signal.kind === "delivery" || signal.kind === "deal") && ["completed", "delivered", "sold"].includes(signal.status ?? ""));
  const serviceActive = signals.some((signal) => signal.kind === "service" && ["open", "active", "scheduled", "in-progress"].includes(signal.status ?? ""));
  const retentionRisk = signals.some((signal) => signal.kind === "retention" && ["at-risk", "lapsed", "overdue"].includes(signal.status ?? ""));
  const repurchaseEligible = sold && !signals.some((signal) => signal.kind === "repurchase" && ["completed", "closed"].includes(signal.status ?? ""));
  const buyingCycles = Math.max(0, input.buyingCycleCount ?? 0, signals.filter((signal) => signal.kind === "lead" || signal.kind === "repurchase").length);
  const activeBuyingCycle = ["open", "working", "qualified"].includes(input.leadStatus ?? "")
    || signals.some((signal) => signal.kind === "lead" && ["open", "working", "qualified"].includes(signal.status ?? ""));
  const latestRecognized = signals.find((signal) => stageOrder.includes(signal.kind));
  let stage = fallbackStage(input);
  if (latestRecognized) {
    const stageByKind: Record<CustomerLifecycleSignalKind, CustomerLifecycleStage> = {
      lead: "engaged", communication: "engaged", appointment: "appointment", showroom: "showroom", deal: "negotiation",
      delivery: sold ? "sold" : "negotiation", ownership: "ownership", service: "service", retention: "retained", repurchase: "repurchase",
    };
    stage = stageByKind[latestRecognized.kind];
  }
  if (serviceActive && stage !== "repurchase") stage = "service";
  if (retentionRisk && !serviceActive && stage !== "repurchase") stage = "retained";
  if (sold && (stage === "prospect" || stage === "engaged" || stage === "negotiation")) stage = "sold";
  return {
    stage,
    buyingCycleCount: buyingCycles,
    activeBuyingCycle,
    sold,
    serviceActive,
    retentionRisk,
    repurchaseEligible,
    ...(signals[0] ? { lastActivityAt: signals[0].occurredAt } : {}),
  };
}
