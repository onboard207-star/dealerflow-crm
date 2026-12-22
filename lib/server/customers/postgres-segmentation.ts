import { createHash } from "node:crypto";
import { assertAudienceActivation, assertAudienceScope, evaluateAudienceMembership, type MarketingAudienceActivation, type MarketingAudienceCustomer, type MarketingAudienceDefinition } from "./segmentation";
import { withTenantDatabaseContext, type DatabaseClient, type DatabasePool } from "@/lib/server/database";

export class MarketingAudienceConflictError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "MarketingAudienceConflictError";
  }
}

export interface PersistedMarketingAudience extends MarketingAudienceDefinition {
  readonly audienceId: string;
  readonly createdBy?: string;
  readonly createdAt: string;
  readonly updatedAt: string;
}

interface AudienceRow {
  audience_id: string;
  organization_id: string;
  location_id: string | null;
  scope: "location" | "organization";
  audience_key: string;
  version: number;
  rule: MarketingAudienceDefinition["rule"];
  active: boolean;
  created_by: string | null;
  created_at: Date;
  updated_at: Date;
}

interface QueryResult<T> { rows: T[]; rowCount?: number | null }

/**
 * Tenant-scoped persistence for the canonical 0077 audience tables.
 * Consent is deliberately evaluated before membership projection; this class
 * never dispatches a communication or calls an external marketing provider.
 */
export class PostgresMarketingAudienceRepository {
  constructor(private readonly pool: DatabasePool, private readonly context: { userId: string; organizationId: string }) {}

  async createAudience(input: Omit<MarketingAudienceDefinition, "organizationId"> & { audienceId: string }, authorization: { actorLocationId?: string; capabilities?: readonly string[] }): Promise<PersistedMarketingAudience> {
    const definition: MarketingAudienceDefinition = { ...input, organizationId: this.context.organizationId };
    assertAudienceScope(definition, this.context.organizationId, authorization);
    return withTenantDatabaseContext(this.pool, this.context, async (client) => {
      const existing = await query<AudienceRow>(client,
        `SELECT audience_id, organization_id, location_id, scope, audience_key, version, rule, active, created_by, created_at, updated_at
           FROM customer_marketing_audiences
          WHERE organization_id=$1 AND audience_key=$2 AND version=$3
          FOR UPDATE`,
        [definition.organizationId, definition.audienceKey, definition.version]);
      if (existing.rows[0]) {
        const current = toAudience(existing.rows[0]);
        if (JSON.stringify(current.rule) !== JSON.stringify(definition.rule) || current.locationId !== (definition.locationId ?? undefined) || (current.scope ?? "location") !== (definition.scope ?? "location")) {
          throw new MarketingAudienceConflictError("Audience key and version are already bound to a different definition.");
        }
        return current;
      }
      const inserted = await query<AudienceRow>(client,
        `INSERT INTO customer_marketing_audiences
          (audience_id, organization_id, location_id, scope, audience_key, version, rule, active, created_by)
         VALUES ($1,$2,$3,$4,$5,$6,$7::jsonb,false,$8)
         RETURNING audience_id, organization_id, location_id, scope, audience_key, version, rule, active, created_by, created_at, updated_at`,
        [input.audienceId, definition.organizationId, definition.locationId ?? null, definition.scope ?? "location", definition.audienceKey, definition.version, JSON.stringify(definition.rule), this.context.userId]);
      if (!inserted.rows[0]) throw new Error("Audience persistence did not return a row.");
      return toAudience(inserted.rows[0]);
    });
  }

  async activateAudience(audienceId: string, activation: MarketingAudienceActivation): Promise<PersistedMarketingAudience> {
    if (activation.organizationId !== this.context.organizationId) throw new Error("Audience activation crossed an organization boundary.");
    return withTenantDatabaseContext(this.pool, this.context, async (client) => {
      const result = await query<AudienceRow>(client,
        `SELECT audience_id, organization_id, location_id, scope, audience_key, version, rule, active, created_by, created_at, updated_at
           FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id=$2 FOR UPDATE`,
        [this.context.organizationId, audienceId]);
      const row = result.rows[0];
      if (!row) throw new Error("Marketing audience was not found in the authorized organization.");
      const current = toAudience(row);
      assertAudienceActivation(current, activation);
      const updated = await query<AudienceRow>(client,
        `UPDATE customer_marketing_audiences SET active=true, updated_at=now()
          WHERE organization_id=$1 AND audience_id=$2
          RETURNING audience_id, organization_id, location_id, scope, audience_key, version, rule, active, created_by, created_at, updated_at`,
        [this.context.organizationId, audienceId]);
      if (!updated.rows[0]) throw new Error("Audience activation did not return a row.");
      return toAudience(updated.rows[0]);
    });
  }

  async projectMembers(audienceId: string, customers: readonly MarketingAudienceCustomer[], activation: MarketingAudienceActivation): Promise<{ inserted: number; skipped: number }> {
    if (activation.organizationId !== this.context.organizationId) throw new Error("Audience membership projection crossed an organization boundary.");
    return withTenantDatabaseContext(this.pool, this.context, async (client) => {
      const result = await query<AudienceRow>(client,
        `SELECT audience_id, organization_id, location_id, scope, audience_key, version, rule, active, created_by, created_at, updated_at
           FROM customer_marketing_audiences WHERE organization_id=$1 AND audience_id=$2 FOR UPDATE`,
        [this.context.organizationId, audienceId]);
      const row = result.rows[0];
      if (!row) throw new Error("Marketing audience was not found in the authorized organization.");
      const definition = toAudience(row);
      assertAudienceActivation(definition, activation);
      let inserted = 0;
      let skipped = 0;
      for (const customer of customers) {
        if (customer.consent.organizationId !== this.context.organizationId || (customer.geography && customer.geography.customerId !== customer.consent.customerId)) {
          throw new Error("Audience membership customer identity is outside the authorized organization.");
        }
        if (!evaluateAudienceMembership(customer, definition, activation)) continue;
        const membershipId = `aem_${createHash("sha256").update(`${this.context.organizationId}:${audienceId}:${customer.consent.customerId}`).digest("hex").slice(0, 32)}`;
        const membership = await query<{ membership_id: string }>(client,
          `INSERT INTO customer_marketing_audience_members (membership_id, organization_id, audience_id, customer_id, rule_version)
           VALUES ($1,$2,$3,$4,$5)
           ON CONFLICT (organization_id, audience_id, customer_id) DO NOTHING
           RETURNING membership_id`,
          [membershipId, this.context.organizationId, audienceId, customer.consent.customerId, definition.version]);
        if (membership.rows[0]) inserted += 1;
        else skipped += 1;
      }
      return { inserted, skipped };
    });
  }
}

async function query<T>(client: DatabaseClient, statement: string, values: readonly unknown[]): Promise<QueryResult<T>> {
  return await client.query(statement, values) as QueryResult<T>;
}

function toAudience(row: AudienceRow): PersistedMarketingAudience {
  return {
    audienceId: row.audience_id,
    organizationId: row.organization_id,
    ...(row.location_id ? { locationId: row.location_id } : {}),
    scope: row.scope,
    audienceKey: row.audience_key,
    version: row.version,
    rule: row.rule,
    active: row.active,
    ...(row.created_by ? { createdBy: row.created_by } : {}),
    createdAt: row.created_at.toISOString(),
    updatedAt: row.updated_at.toISOString(),
  };
}
