CREATE TABLE "transaction_outbox"(
  "event_id" text PRIMARY KEY,
  "organization_id" text NOT NULL,
  "receipt_id" text NOT NULL,
  "aggregate_type" text NOT NULL,
  "aggregate_id" text NOT NULL,
  "event_type" text NOT NULL,
  "schema_version" integer NOT NULL CHECK("schema_version">0),
  "idempotency_key" text NOT NULL,
  "payload" jsonb NOT NULL,
  "state" text NOT NULL DEFAULT 'pending' CHECK("state" IN('pending','leased','delivered','retryable','dead_letter','unknown')),
  "attempt_count" integer NOT NULL DEFAULT 0 CHECK("attempt_count">=0),
  "next_attempt_at" timestamptz NOT NULL DEFAULT now(),
  "lease_owner" text,
  "lease_token" bigint NOT NULL DEFAULT 0,
  "lease_until" timestamptz,
  "last_error_code" text,
  "last_error_context" jsonb,
  "delivered_at" timestamptz,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "transaction_outbox_org_event_unique" UNIQUE("organization_id","event_id"),
  CONSTRAINT "transaction_outbox_idempotency_unique" UNIQUE("organization_id","idempotency_key"),
  CONSTRAINT "transaction_outbox_receipt_fk" FOREIGN KEY("organization_id","receipt_id") REFERENCES "transaction_receipts"("organization_id","receipt_id")
);
CREATE INDEX "transaction_outbox_due_idx" ON "transaction_outbox"("state","next_attempt_at","created_at");
CREATE INDEX "transaction_outbox_aggregate_idx" ON "transaction_outbox"("organization_id","aggregate_type","aggregate_id");
ALTER TABLE "transaction_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_outbox" FORCE ROW LEVEL SECURITY;
CREATE POLICY "transaction_outbox_current_tenant_select" ON "transaction_outbox" FOR SELECT USING("organization_id"=nullif(current_setting('app.organization_id',true),''));
CREATE POLICY "transaction_outbox_current_tenant_insert" ON "transaction_outbox" FOR INSERT WITH CHECK("organization_id"=nullif(current_setting('app.organization_id',true),''));
REVOKE UPDATE, DELETE ON "transaction_outbox" FROM PUBLIC;
