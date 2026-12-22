import {
  MASTERMIND_PROVIDER_ID,
  type ExternalConnector,
  type ExternalRecord,
  type MastermindCustomerIdentity,
  type MastermindSoldCustomerEnrollmentIntent,
} from "./connector-platform";

export interface MastermindCanonicalCustomer {
  readonly organizationId: string;
  readonly locationId: string;
  readonly customerId: string;
  readonly displayName: string;
  readonly ownershipVersion: string;
  readonly observedAt: string;
}

export interface MastermindOwnershipEvidence {
  readonly id: string;
  readonly organizationId: string;
  readonly customerId: string;
  readonly vehicleId: string;
  readonly occurredAt: string;
  readonly status: "current" | "previous";
}

export interface MastermindSyncPlan {
  readonly provider: typeof MASTERMIND_PROVIDER_ID;
  readonly organizationId: string;
  readonly customerId: string;
  readonly idempotencyKey: string;
  readonly records: readonly ExternalRecord[];
}

function assertScope(organizationId: string, customerId: string, values: readonly { organizationId: string; customerId: string }[]): void {
  for (const value of values) {
    if (value.organizationId !== organizationId || value.customerId !== customerId) {
      throw new Error("Mastermind synchronization evidence is outside the canonical customer scope.");
    }
  }
}

/** Builds internal records for the existing outbox worker; it never calls Mastermind. */
export function planMastermindSynchronization(
  customer: MastermindCanonicalCustomer,
  identity: MastermindCustomerIdentity | undefined,
  enrollment: MastermindSoldCustomerEnrollmentIntent,
  ownershipHistory: readonly MastermindOwnershipEvidence[],
): MastermindSyncPlan {
  if (customer.organizationId !== enrollment.organizationId || customer.customerId !== enrollment.customerId || customer.locationId !== enrollment.locationId) {
    throw new Error("Mastermind enrollment and canonical customer must share organization, location and customer identity.");
  }
  assertScope(customer.organizationId, customer.customerId, ownershipHistory);
  if (identity && (identity.organizationId !== customer.organizationId || identity.customerId !== customer.customerId)) {
    throw new Error("Mastermind identity is outside the canonical customer scope.");
  }
  const externalCustomerId = identity?.externalCustomerId ?? `pending:${customer.customerId}`;
  const customerRecord: ExternalRecord = {
    objectType: "customer",
    externalId: externalCustomerId,
    observedAt: customer.observedAt,
    attributes: { provider: MASTERMIND_PROVIDER_ID, organizationId: customer.organizationId, locationId: customer.locationId, customerId: customer.customerId, displayName: customer.displayName, ownershipVersion: customer.ownershipVersion },
  };
  const ownershipRecords = ownershipHistory.map((entry) => ({
    objectType: "vehicle_ownership",
    externalId: `${externalCustomerId}:ownership:${entry.id}`,
    observedAt: entry.occurredAt,
    attributes: { provider: MASTERMIND_PROVIDER_ID, organizationId: entry.organizationId, customerId: entry.customerId, vehicleId: entry.vehicleId, status: entry.status },
  } satisfies ExternalRecord));
  return { provider: MASTERMIND_PROVIDER_ID, organizationId: customer.organizationId, customerId: customer.customerId, idempotencyKey: enrollment.idempotencyKey, records: [customerRecord, ...ownershipRecords] };
}

export function reconcileMastermindIdentity(
  canonical: Pick<MastermindCanonicalCustomer, "organizationId" | "customerId" | "ownershipVersion">,
  incoming: MastermindCustomerIdentity,
): "unchanged" | "conflict" {
  if (incoming.organizationId !== canonical.organizationId || incoming.customerId !== canonical.customerId) {
    throw new Error("Mastermind identity reconciliation crossed a tenant or customer boundary.");
  }
  return incoming.ownershipVersion === canonical.ownershipVersion ? "unchanged" : "conflict";
}

/** In-memory receiver used only by offline tests; it models stable external IDs and no network. */
export class SyntheticMastermindConnector implements Pick<ExternalConnector, "providerId" | "push" | "pull"> {
  readonly providerId = MASTERMIND_PROVIDER_ID;
  private readonly records = new Map<string, ExternalRecord>();

  async push(_context: Parameters<NonNullable<ExternalConnector["push"]>>[0], _credentials: Readonly<Record<string, string>>, records: readonly ExternalRecord[]) {
    let created = 0;
    let updated = 0;
    let skipped = 0;
    for (const record of records) {
      const key = `${record.objectType}:${record.externalId}`;
      const current = this.records.get(key);
      if (!current) { this.records.set(key, record); created += 1; continue; }
      if (JSON.stringify(current) === JSON.stringify(record)) { skipped += 1; continue; }
      this.records.set(key, record); updated += 1;
    }
    return { examined: records.length, created, updated, skipped, rejected: 0, failed: 0 };
  }

  async pull() { return { records: [...this.records.values()] }; }
}
