-- Candidate only. This is deliberately outside drizzle/ and _journal.json
-- until the missing 0072-0074 snapshots are recovered or a forward
-- reconciliation is separately approved.
ALTER TABLE "customers"
  ADD COLUMN IF NOT EXISTS "postal_code" text,
  ADD COLUMN IF NOT EXISTS "city" text,
  ADD COLUMN IF NOT EXISTS "region_code" text,
  ADD COLUMN IF NOT EXISTS "country_code" text DEFAULT 'US';
UPDATE "customers" SET "country_code"='US' WHERE "country_code" IS NULL;
ALTER TABLE "customers" ALTER COLUMN "country_code" SET DEFAULT 'US';
ALTER TABLE "customers" ADD CONSTRAINT "customers_postal_code_length" CHECK ("postal_code" IS NULL OR char_length(trim("postal_code")) BETWEEN 3 AND 16);
ALTER TABLE "customers" ADD CONSTRAINT "customers_country_code_format" CHECK ("country_code" IS NULL OR "country_code" ~ '^[A-Z]{2}$');
CREATE INDEX IF NOT EXISTS "customers_organization_postal_idx" ON "customers" USING btree ("organization_id","postal_code");

CREATE TABLE "customer_marketing_audiences" (
  "audience_id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL REFERENCES "public"."organizations"("id") ON DELETE cascade,
  "location_id" text,
  "scope" text DEFAULT 'location' NOT NULL,
  "audience_key" text NOT NULL,
  "version" integer DEFAULT 1 NOT NULL,
  "rule" jsonb NOT NULL,
  "active" boolean DEFAULT true NOT NULL,
  "created_by" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "customer_marketing_audiences_id_format" CHECK ("audience_id" ~ '^aud_[a-z0-9_-]{6,64}$'),
  CONSTRAINT "customer_marketing_audiences_version_positive" CHECK ("version" > 0),
  CONSTRAINT "customer_marketing_audiences_scope_check" CHECK (("scope"='location' AND "location_id" IS NOT NULL) OR ("scope"='organization' AND "location_id" IS NULL)),
  CONSTRAINT "customer_marketing_audiences_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE restrict,
  CONSTRAINT "customer_marketing_audiences_creator_membership_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict
);
CREATE UNIQUE INDEX "customer_marketing_audiences_org_id_unique" ON "customer_marketing_audiences" USING btree ("organization_id","audience_id");
CREATE UNIQUE INDEX "customer_marketing_audiences_org_key_version_unique" ON "customer_marketing_audiences" USING btree ("organization_id","audience_key","version");
CREATE INDEX "customer_marketing_audiences_org_active_idx" ON "customer_marketing_audiences" USING btree ("organization_id","active");
CREATE INDEX "customer_marketing_audiences_org_location_idx" ON "customer_marketing_audiences" USING btree ("organization_id","location_id","active");
ALTER TABLE "customer_marketing_audiences" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_marketing_audiences" FORCE ROW LEVEL SECURITY;
CREATE POLICY "customer_marketing_audiences_current_tenant" ON "customer_marketing_audiences" FOR ALL USING ("organization_id"=nullif(current_setting('app.organization_id',true),'')) WITH CHECK ("organization_id"=nullif(current_setting('app.organization_id',true),''));

CREATE TABLE "customer_marketing_audience_members" (
  "membership_id" text PRIMARY KEY NOT NULL,
  "organization_id" text NOT NULL,
  "audience_id" text NOT NULL,
  "customer_id" text NOT NULL,
  "rule_version" integer NOT NULL,
  "evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "customer_marketing_audience_members_id_format" CHECK ("membership_id" ~ '^aem_[a-z0-9_-]{6,64}$'),
  CONSTRAINT "customer_marketing_audience_members_rule_version_positive" CHECK ("rule_version" > 0),
  CONSTRAINT "customer_marketing_audience_members_same_org_audience_fk" FOREIGN KEY ("organization_id","audience_id") REFERENCES "public"."customer_marketing_audiences"("organization_id","audience_id") ON DELETE cascade,
  CONSTRAINT "customer_marketing_audience_members_same_org_customer_fk" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."customers"("organization_id","id") ON DELETE cascade
);
CREATE UNIQUE INDEX "customer_marketing_audience_members_org_audience_customer_unique" ON "customer_marketing_audience_members" USING btree ("organization_id","audience_id","customer_id");
CREATE INDEX "customer_marketing_audience_members_org_customer_idx" ON "customer_marketing_audience_members" USING btree ("organization_id","customer_id");
ALTER TABLE "customer_marketing_audience_members" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "customer_marketing_audience_members" FORCE ROW LEVEL SECURITY;
CREATE POLICY "customer_marketing_audience_members_current_tenant" ON "customer_marketing_audience_members" FOR ALL USING ("organization_id"=nullif(current_setting('app.organization_id',true),'')) WITH CHECK ("organization_id"=nullif(current_setting('app.organization_id',true),''));
