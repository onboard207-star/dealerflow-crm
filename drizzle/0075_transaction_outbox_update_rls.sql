ALTER TABLE "transaction_outbox" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_receipts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_receipts" FORCE ROW LEVEL SECURITY;
ALTER TABLE "transaction_outbox" FORCE ROW LEVEL SECURITY;
ALTER TABLE "transaction_outbox_delivery_attempts" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "transaction_outbox_delivery_attempts" FORCE ROW LEVEL SECURITY;
CREATE POLICY "transaction_outbox_current_tenant_update" ON "transaction_outbox" AS PERMISSIVE FOR UPDATE TO public USING ("organization_id"=nullif(current_setting('app.organization_id',true),'')) WITH CHECK ("organization_id"=nullif(current_setting('app.organization_id',true),''));
