CREATE TABLE "transaction_outbox_delivery_attempts"(
  "attempt_id" text PRIMARY KEY,
  "organization_id" text NOT NULL,
  "event_id" text NOT NULL,
  "lease_owner" text NOT NULL,
  "lease_token" bigint NOT NULL,
  "outcome" text NOT NULL CHECK("outcome" IN('delivered','retryable','dead_letter','unknown')),
  "error_code" text,
  "evidence" jsonb,
  "created_at" timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT "outbox_attempt_event_fk" FOREIGN KEY("organization_id","event_id") REFERENCES "transaction_outbox"("organization_id","event_id")
);
CREATE INDEX "outbox_attempts_event_idx" ON "transaction_outbox_delivery_attempts"("organization_id","event_id","created_at");
ALTER TABLE "transaction_outbox_delivery_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_outbox_delivery_attempts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "outbox_attempts_current_tenant_select" ON "transaction_outbox_delivery_attempts" FOR SELECT USING("organization_id"=nullif(current_setting('app.organization_id',true),''));
CREATE POLICY "outbox_attempts_current_tenant_insert" ON "transaction_outbox_delivery_attempts" FOR INSERT WITH CHECK("organization_id"=nullif(current_setting('app.organization_id',true),''));
REVOKE UPDATE, DELETE ON "transaction_outbox_delivery_attempts" FROM PUBLIC;
