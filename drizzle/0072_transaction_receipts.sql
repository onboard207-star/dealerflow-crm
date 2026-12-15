CREATE TABLE "transaction_receipts"(
  "receipt_id" text PRIMARY KEY,
  "organization_id" text NOT NULL,
  "location_id" text,
  "operation_id" text NOT NULL,
  "operation_type" text NOT NULL,
  "schema_version" integer NOT NULL CHECK("schema_version">0),
  "idempotency_key" text NOT NULL,
  "request_fingerprint" text NOT NULL,
  "actor_user_id" text NOT NULL,
  "authorization_provenance" jsonb NOT NULL,
  "entity_type" text,
  "entity_id" text,
  "outcome" text NOT NULL CHECK("outcome" IN('committed','rejected','unknown','reconciled')),
  "committed_evidence" jsonb,
  "reconciliation_status" text NOT NULL DEFAULT 'not_required' CHECK("reconciliation_status" IN('not_required','pending','resolved','conflict')),
  "created_at" timestamptz NOT NULL DEFAULT now(),
  "reconciled_at" timestamptz,
  CONSTRAINT "transaction_receipts_org_id_unique" UNIQUE("organization_id","receipt_id"),
  CONSTRAINT "transaction_receipts_operation_unique" UNIQUE("organization_id","operation_id"),
  CONSTRAINT "transaction_receipts_idempotency_unique" UNIQUE("organization_id","idempotency_key","schema_version"),
  CONSTRAINT "transaction_receipts_location_fk" FOREIGN KEY("organization_id","location_id") REFERENCES "locations"("organization_id","id"),
  CONSTRAINT "transaction_receipts_actor_fk" FOREIGN KEY("organization_id","actor_user_id") REFERENCES "organization_memberships"("organization_id","user_id")
);
CREATE INDEX "transaction_receipts_entity_idx" ON "transaction_receipts"("organization_id","entity_type","entity_id");
CREATE INDEX "transaction_receipts_reconcile_idx" ON "transaction_receipts"("organization_id","reconciliation_status","created_at");
ALTER TABLE "transaction_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_receipts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "transaction_receipts_current_tenant_select" ON "transaction_receipts" FOR SELECT USING("organization_id"=nullif(current_setting('app.organization_id',true),''));
CREATE POLICY "transaction_receipts_current_tenant_insert" ON "transaction_receipts" FOR INSERT WITH CHECK("organization_id"=nullif(current_setting('app.organization_id',true),''));
CREATE POLICY "transaction_receipts_authorized_reconcile" ON "transaction_receipts" FOR UPDATE USING(
  "organization_id"=nullif(current_setting('app.organization_id',true),'')
  AND "outcome"='unknown' AND "reconciliation_status"='pending'
  AND "actor_user_id"=nullif(current_setting('app.user_id',true),'')
) WITH CHECK("organization_id"=nullif(current_setting('app.organization_id',true),'') AND "outcome"='reconciled' AND "reconciliation_status"='resolved');
REVOKE UPDATE, DELETE ON "transaction_receipts" FROM PUBLIC;
