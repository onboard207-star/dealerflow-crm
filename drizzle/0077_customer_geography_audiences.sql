CREATE TABLE "customer_marketing_audience_members" (
	"membership_id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"audience_id" text NOT NULL,
	"customer_id" text NOT NULL,
	"rule_version" integer NOT NULL,
	"evaluated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_marketing_audience_members_id_format" CHECK ("customer_marketing_audience_members"."membership_id" ~ '^aem_[a-z0-9_-]{6,64}$'),
	CONSTRAINT "customer_marketing_audience_members_rule_version_positive" CHECK ("customer_marketing_audience_members"."rule_version" > 0)
);
--> statement-breakpoint
ALTER TABLE "customer_marketing_audience_members" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_marketing_audience_members" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
CREATE TABLE "customer_marketing_audiences" (
	"audience_id" text PRIMARY KEY NOT NULL,
	"organization_id" text NOT NULL,
	"location_id" text,
	"scope" text DEFAULT 'location' NOT NULL,
	"audience_key" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"rule" jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_by" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "customer_marketing_audiences_id_format" CHECK ("customer_marketing_audiences"."audience_id" ~ '^aud_[a-z0-9_-]{6,64}$'),
	CONSTRAINT "customer_marketing_audiences_version_positive" CHECK ("customer_marketing_audiences"."version" > 0),
	CONSTRAINT "customer_marketing_audiences_scope_check" CHECK (("customer_marketing_audiences"."scope"='location' and "customer_marketing_audiences"."location_id" is not null) or ("customer_marketing_audiences"."scope"='organization' and "customer_marketing_audiences"."location_id" is null))
);
--> statement-breakpoint
ALTER TABLE "customer_marketing_audiences" ENABLE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customer_marketing_audiences" FORCE ROW LEVEL SECURITY;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "postal_code" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "city" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "region_code" text;--> statement-breakpoint
ALTER TABLE "customers" ADD COLUMN "country_code" text DEFAULT 'US';--> statement-breakpoint
CREATE UNIQUE INDEX "customer_marketing_audiences_org_id_unique" ON "customer_marketing_audiences" USING btree ("organization_id","audience_id");--> statement-breakpoint
ALTER TABLE "customer_marketing_audience_members" ADD CONSTRAINT "customer_marketing_audience_members_same_org_audience_fk" FOREIGN KEY ("organization_id","audience_id") REFERENCES "public"."customer_marketing_audiences"("organization_id","audience_id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_marketing_audience_members" ADD CONSTRAINT "customer_marketing_audience_members_same_org_customer_fk" FOREIGN KEY ("organization_id","customer_id") REFERENCES "public"."customers"("organization_id","id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_marketing_audiences" ADD CONSTRAINT "customer_marketing_audiences_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_marketing_audiences" ADD CONSTRAINT "customer_marketing_audiences_location_fk" FOREIGN KEY ("organization_id","location_id") REFERENCES "public"."locations"("organization_id","id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "customer_marketing_audiences" ADD CONSTRAINT "customer_marketing_audiences_creator_membership_fk" FOREIGN KEY ("organization_id","created_by") REFERENCES "public"."organization_memberships"("organization_id","user_id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "customer_marketing_audience_members_org_audience_customer_unique" ON "customer_marketing_audience_members" USING btree ("organization_id","audience_id","customer_id");--> statement-breakpoint
CREATE INDEX "customer_marketing_audience_members_org_customer_idx" ON "customer_marketing_audience_members" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE UNIQUE INDEX "customer_marketing_audiences_org_key_version_unique" ON "customer_marketing_audiences" USING btree ("organization_id","audience_key","version");--> statement-breakpoint
CREATE INDEX "customer_marketing_audiences_org_active_idx" ON "customer_marketing_audiences" USING btree ("organization_id","active");--> statement-breakpoint
CREATE INDEX "customer_marketing_audiences_org_location_idx" ON "customer_marketing_audiences" USING btree ("organization_id","location_id","active");--> statement-breakpoint
CREATE INDEX "customers_organization_postal_idx" ON "customers" USING btree ("organization_id","postal_code");--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_postal_code_length" CHECK ("customers"."postal_code" is null or char_length(trim("customers"."postal_code")) between 3 and 16);--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_country_code_format" CHECK ("customers"."country_code" is null or "customers"."country_code" ~ '^[A-Z]{2}$');--> statement-breakpoint
CREATE POLICY "customer_marketing_audience_members_current_tenant" ON "customer_marketing_audience_members" AS PERMISSIVE FOR ALL TO public USING ("organization_id"=nullif(current_setting('app.organization_id',true),'')) WITH CHECK ("organization_id"=nullif(current_setting('app.organization_id',true),''));--> statement-breakpoint
CREATE POLICY "customer_marketing_audiences_current_tenant" ON "customer_marketing_audiences" AS PERMISSIVE FOR ALL TO public USING ("organization_id"=nullif(current_setting('app.organization_id',true),'')) WITH CHECK ("organization_id"=nullif(current_setting('app.organization_id',true),''));
