import {
  bigint,
  boolean,
  check,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgPolicy,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";

export const tenantVerticalEnum = pgEnum("tenant_vertical", [
  "automotive",
  "marine",
  "powersports",
  "inventory-sales",
]);

export const membershipStatusEnum = pgEnum("membership_status", [
  "invited",
  "active",
  "suspended",
  "revoked",
]);
export const organizationInvitationStatusEnum = pgEnum("organization_invitation_status", ["pending", "accepted", "revoked", "expired"]);

export const customerStatusEnum = pgEnum("customer_status", [
  "active",
  "inactive",
  "archived",
]);

export const leadStatusEnum = pgEnum("lead_status", [
  "open",
  "working",
  "qualified",
  "sold",
  "lost",
  "archived",
]);

export const appointmentStatusEnum = pgEnum("appointment_status", [
  "scheduled",
  "confirmed",
  "arrived",
  "completed",
  "cancelled",
  "no-show",
]);
export const showroomVisitStatusEnum=pgEnum("showroom_visit_status",["checked-in","active","completed","cancelled"]);

export const taskStatusEnum = pgEnum("task_status", [
  "open",
  "in-progress",
  "completed",
  "cancelled",
]);

export const taskPriorityEnum = pgEnum("task_priority", [
  "low",
  "normal",
  "high",
  "urgent",
]);

export const communicationChannelEnum = pgEnum("communication_channel", [
  "call",
  "sms",
  "email",
]);

export const communicationDirectionEnum = pgEnum("communication_direction", [
  "inbound",
  "outbound",
]);

export const communicationStatusEnum = pgEnum("communication_status", [
  "attempted",
  "sent",
  "delivered",
  "received",
  "failed",
]);

export const integrationEventStatusEnum = pgEnum("integration_event_status", [
  "pending",
  "processed",
  "unmatched",
  "failed",
]);

export const consentActionEnum = pgEnum("consent_action", ["granted", "revoked"]);
export const consentPurposeEnum = pgEnum("consent_purpose", ["operational", "marketing"]);
export const consentBasisEnum = pgEnum("consent_basis", ["express-written", "customer-initiated", "not-applicable"]);
export const sendAttemptStatusEnum = pgEnum("send_attempt_status", [
  "queued", "dispatching", "accepted", "delivery-unknown", "rejected",
]);
export const inventoryStatusEnum = pgEnum("inventory_status", [
  "available", "hold", "sold", "unavailable",
]);
export const vehicleInterestRoleEnum = pgEnum("vehicle_interest_role", [
  "primary", "alternative", "trade",
]);
export const vehicleInterestStatusEnum = pgEnum("vehicle_interest_status", [
  "active", "inactive", "purchased", "traded",
]);
export const dealStatusEnum = pgEnum("deal_status", [
  "draft", "working", "pending-approval", "approved", "contracted", "delivered", "cancelled",
]);
export const purchaseTypeEnum = pgEnum("purchase_type", ["cash", "finance", "lease"]);
export const quoteStatusEnum = pgEnum("quote_status", ["draft", "presented", "accepted", "rejected", "expired"]);
export const quoteLineCategoryEnum = pgEnum("quote_line_category", ["vehicle", "product", "accessory", "fee", "tax", "discount"]);
export const quoteApprovalStatusEnum = pgEnum("quote_approval_status", ["pending", "approved", "declined"]);
export const financeTermSourceTypeEnum = pgEnum("finance_term_source_type", ["manual-entry", "lender-quote", "oem-program", "dealer-program"]);
export const leaseTermSourceTypeEnum = pgEnum("lease_term_source_type", ["manual-entry", "lender-quote", "oem-program", "dealer-program"]);
export const incentiveSourceTypeEnum = pgEnum("incentive_source_type", ["oem-program", "dealer-program", "lender-program", "government-program"]);
export const incentiveEligibilityStatusEnum = pgEnum("incentive_eligibility_status", ["pending", "verified", "ineligible"]);
export const backendProductTypeEnum = pgEnum("backend_product_type", ["service-contract", "gap", "maintenance", "tire-wheel", "appearance", "key-replacement", "accessory", "other"]);
export const tradeAppraisalStatusEnum = pgEnum("trade_appraisal_status", ["draft", "presented", "accepted", "rejected", "expired", "acquired"]);
export const deliveryStatusEnum = pgEnum("delivery_status", ["scheduled", "ready", "completed", "cancelled"]);
export const transactionalEmailKindEnum = pgEnum("transactional_email_kind", ["email-verification", "password-reset", "organization-invitation", "commercial-demo-request"]);
export const transactionalEmailStatusEnum = pgEnum("transactional_email_status", ["queued", "sending", "sent", "failed"]);
export const aiRecommendationStatusEnum = pgEnum("ai_recommendation_status", ["pending","completed","refused","failed"]);
export const aiReviewDecisionEnum = pgEnum("ai_review_decision", ["accepted","dismissed"]);

const timestamps = {
  createdAt: timestamp("created_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true })
    .defaultNow()
    .notNull(),
};

export const transactionalEmailMessages = pgTable(
  "transactional_email_messages",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").references(() => organizations.id, { onDelete: "cascade" }),
    invitationId: text("invitation_id"),
    kind: transactionalEmailKindEnum("kind").notNull(),
    recipientEmail: text("recipient_email").notNull(),
    subject: text("subject").notNull(),
    textBody: text("text_body").notNull(),
    htmlBody: text("html_body").notNull(),
    status: transactionalEmailStatusEnum("status").default("queued").notNull(),
    attemptCount: integer("attempt_count").default(0).notNull(),
    notBefore: timestamp("not_before", { withTimezone: true }).defaultNow().notNull(),
    lastErrorCode: text("last_error_code"),
    providerMessageId: text("provider_message_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    ...timestamps,
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (table) => [
    uniqueIndex("transactional_email_idempotency_unique").on(table.idempotencyKey),
    index("transactional_email_due_idx").on(table.notBefore, table.createdAt),
    index("transactional_email_invitation_idx").on(table.organizationId, table.invitationId, table.createdAt),
    check("transactional_email_id_format", sql`${table.id} ~ '^tem_[a-z0-9_-]{6,64}$'`),
    check("transactional_email_attempt_count", sql`${table.attemptCount} >= 0 and ${table.attemptCount} <= 10`),
    check("transactional_email_invitation_scope", sql`(${table.invitationId} is null) = (${table.organizationId} is null)`),
    foreignKey({ columns: [table.organizationId, table.invitationId], foreignColumns: [organizationInvitations.organizationId, organizationInvitations.id], name: "transactional_email_same_org_invitation_fk" }),
  ],
);

export const commercialDemoRequests = pgTable(
  "commercial_demo_requests",
  {
    id: text("id").primaryKey(), firstName: text("first_name").notNull(), lastName: text("last_name").notNull(), workEmail: text("work_email").notNull(), phone: text("phone"), dealershipName: text("dealership_name").notNull(), role: text("role").notNull(), rooftopRange: text("rooftop_range").notNull(), currentCrm: text("current_crm"), primaryInterest: text("primary_interest").notNull(), preferredContactMethod: text("preferred_contact_method").notNull(), notes: text("notes"), status: text("status").default("received").notNull(), idempotencyKey: text("idempotency_key").notNull(), deduplicationKey: text("deduplication_key").notNull(), requestFingerprint: text("request_fingerprint").notNull(), networkFingerprint: text("network_fingerprint").notNull(), ...timestamps,
  },
  (table) => [
    uniqueIndex("commercial_demo_requests_idempotency_unique").on(table.idempotencyKey), uniqueIndex("commercial_demo_requests_deduplication_unique").on(table.deduplicationKey), index("commercial_demo_requests_network_created_idx").on(table.networkFingerprint,table.createdAt), index("commercial_demo_requests_email_created_idx").on(table.workEmail,table.createdAt), check("commercial_demo_requests_id_format",sql`${table.id} ~ '^cdr_[a-z0-9_-]{6,64}$'`), check("commercial_demo_requests_status",sql`${table.status} in ('received','notification-queued','notified','notification-failed','closed')`), check("commercial_demo_requests_contact",sql`${table.preferredContactMethod} in ('Email','Phone')`),
  ],
);

export const commercialDemoRequestEvents = pgTable(
  "commercial_demo_request_events",
  { id:text("id").primaryKey(),requestId:text("request_id").notNull().references(()=>commercialDemoRequests.id,{onDelete:"restrict"}),eventType:text("event_type").notNull(),evidence:jsonb("evidence").$type<Record<string,unknown>>(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull() },
  (table)=>[index("commercial_demo_request_events_request_idx").on(table.requestId,table.createdAt),check("commercial_demo_request_events_id_format",sql`${table.id} ~ '^cde_[a-z0-9_-]{6,64}$'`)],
);

export const organizations = pgTable(
  "organizations",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    vertical: tenantVerticalEnum("vertical").notNull(),
    dataClass: text("data_class").default("production").notNull(),
    active: boolean("active").default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("organizations_slug_unique").on(table.slug),
    check("organizations_id_format", sql`${table.id} ~ '^org_[a-z0-9_-]{6,64}$'`),
    check("organizations_slug_format", sql`${table.slug} ~ '^[a-z0-9]+(-[a-z0-9]+)*$'`),
    check("organizations_data_class", sql`${table.dataClass} in ('demo','pilot','production')`),
  ],
);

export const organizationConfigurations = pgTable(
  "organization_configurations",
  {
    organizationId: text("organization_id")
      .primaryKey()
      .references(() => organizations.id, { onDelete: "cascade" }),
    productName: text("product_name").notNull(),
    customDomain: text("custom_domain"),
    brand: jsonb("brand").$type<Record<string, unknown>>().default({}).notNull(),
    features: jsonb("features")
      .$type<Record<string, boolean>>()
      .default({})
      .notNull(),
    terminology: jsonb("terminology")
      .$type<Record<string, string>>()
      .default({})
      .notNull(),
    version: text("version").notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("organization_configurations_domain_unique")
      .on(table.customDomain)
      .where(sql`${table.customDomain} is not null`),
  ],
);

export const organizationConfigurationVersions = pgTable("organization_configuration_versions",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),configuration:jsonb("configuration").$type<Record<string,unknown>>().notNull(),changeKind:text("change_kind").notNull(),restoredFromId:text("restored_from_id"),createdBy:text("created_by").references(()=>users.id,{onDelete:"restrict"}),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),
},(table)=>[uniqueIndex("configuration_versions_organization_id_unique").on(table.organizationId,table.id),index("configuration_versions_created_idx").on(table.organizationId,table.createdAt),foreignKey({columns:[table.organizationId,table.restoredFromId],foreignColumns:[table.organizationId,table.id],name:"configuration_versions_same_org_restore_fk"}),check("configuration_versions_id_format",sql`${table.id} ~ '^ocv_[a-z0-9_-]{6,64}$'`),check("configuration_versions_change_kind",sql`${table.changeKind} in ('update','rollback')`),check("configuration_versions_restore_consistency",sql`(${table.changeKind}='rollback')=(${table.restoredFromId} is not null)`)]);

export const locations = pgTable(
  "locations",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    name: text("name").notNull(),
    timezone: text("timezone").notNull(),
    active: boolean("active").default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("locations_organization_slug_unique").on(
      table.organizationId,
      table.slug,
    ),
    uniqueIndex("locations_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("locations_organization_idx").on(table.organizationId),
    check("locations_id_format", sql`${table.id} ~ '^loc_[a-z0-9_-]{6,64}$'`),
  ],
);

export const users = pgTable(
  "users",
  {
    id: text("id").primaryKey(),
    email: text("email").notNull(),
    displayName: text("display_name").notNull(),
    emailVerified: boolean("email_verified").default(false).notNull(),
    imageUrl: text("image_url"),
    active: boolean("active").default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("users_email_unique").on(sql`lower(${table.email})`),
    check("users_id_format", sql`${table.id} ~ '^usr_[a-z0-9_-]{6,64}$'`),
  ],
);

export const authSessions = pgTable(
  "auth_sessions",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    token: text("token").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("auth_sessions_token_unique").on(table.token),
    index("auth_sessions_user_idx").on(table.userId),
  ],
);

export const authAccounts = pgTable(
  "auth_accounts",
  {
    id: text("id").primaryKey(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    issuer: text("issuer").notNull(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    accessTokenExpiresAt: timestamp("access_token_expires_at", {
      withTimezone: true,
    }),
    refreshTokenExpiresAt: timestamp("refresh_token_expires_at", {
      withTimezone: true,
    }),
    scope: text("scope"),
    idToken: text("id_token"),
    password: text("password"),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("auth_accounts_issuer_account_unique").on(
      table.issuer,
      table.accountId,
    ),
    index("auth_accounts_user_idx").on(table.userId),
  ],
);

export const authVerifications = pgTable(
  "auth_verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    ...timestamps,
  },
  (table) => [
    index("auth_verifications_identifier_idx").on(table.identifier),
  ],
);

export const organizationMemberships = pgTable(
  "organization_memberships",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    status: membershipStatusEnum("status").default("invited").notNull(),
    allLocations: boolean("all_locations").default(false).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("organization_memberships_org_user_unique").on(
      table.organizationId,
      table.userId,
    ),
    uniqueIndex("organization_memberships_org_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("organization_memberships_user_idx").on(table.userId),
    check(
      "organization_memberships_id_format",
      sql`${table.id} ~ '^mem_[a-z0-9_-]{6,64}$'`,
    ),
  ],
);

export const membershipLocations = pgTable(
  "membership_locations",
  {
    membershipId: text("membership_id")
      .notNull()
      .references(() => organizationMemberships.id, { onDelete: "cascade" }),
    locationId: text("location_id")
      .notNull()
      .references(() => locations.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.membershipId, table.locationId] }),
    index("membership_locations_organization_idx").on(table.organizationId),
    foreignKey({
      columns: [table.organizationId, table.membershipId],
      foreignColumns: [
        organizationMemberships.organizationId,
        organizationMemberships.id,
      ],
      name: "membership_locations_same_organization_membership_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "membership_locations_same_organization_location_fk",
    }),
  ],
);

export const roles = pgTable(
  "roles",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    key: text("key").notNull(),
    name: text("name").notNull(),
    description: text("description"),
    system: boolean("system").default(false).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("roles_organization_key_unique").on(
      table.organizationId,
      table.key,
    ),
    uniqueIndex("roles_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    check("roles_id_format", sql`${table.id} ~ '^rol_[a-z0-9_-]{6,64}$'`),
  ],
);

export const roleCapabilities = pgTable(
  "role_capabilities",
  {
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    capability: text("capability").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.roleId, table.capability] }),
    index("role_capabilities_organization_idx").on(table.organizationId),
    foreignKey({
      columns: [table.organizationId, table.roleId],
      foreignColumns: [roles.organizationId, roles.id],
      name: "role_capabilities_same_organization_role_fk",
    }),
  ],
);

export const membershipRoles = pgTable(
  "membership_roles",
  {
    membershipId: text("membership_id")
      .notNull()
      .references(() => organizationMemberships.id, { onDelete: "cascade" }),
    roleId: text("role_id")
      .notNull()
      .references(() => roles.id, { onDelete: "cascade" }),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.membershipId, table.roleId] }),
    index("membership_roles_organization_idx").on(table.organizationId),
    foreignKey({
      columns: [table.organizationId, table.membershipId],
      foreignColumns: [
        organizationMemberships.organizationId,
        organizationMemberships.id,
      ],
      name: "membership_roles_same_organization_membership_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.roleId],
      foreignColumns: [roles.organizationId, roles.id],
      name: "membership_roles_same_organization_role_fk",
    }),
  ],
);

export const organizationInvitations = pgTable("organization_invitations", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  email: text("email").notNull(), tokenHash: text("token_hash").notNull(), idempotencyKey: text("idempotency_key").notNull(), status: organizationInvitationStatusEnum("status").default("pending").notNull(),
  allLocations: boolean("all_locations").default(false).notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(), invitedBy: text("invited_by").references(() => users.id, { onDelete: "restrict" }),
  acceptedBy: text("accepted_by").references(() => users.id, { onDelete: "set null" }), acceptedAt: timestamp("accepted_at", { withTimezone: true }), resendCount: integer("resend_count").default(0).notNull(), lastSentAt: timestamp("last_sent_at", { withTimezone: true }).defaultNow().notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }), revokedBy: text("revoked_by").references(() => users.id, { onDelete: "set null" }), ...timestamps,
}, (table) => [
  uniqueIndex("organization_invitations_token_unique").on(table.tokenHash), uniqueIndex("organization_invitations_org_id_unique").on(table.organizationId, table.id), uniqueIndex("organization_invitations_idempotency_unique").on(table.organizationId, table.idempotencyKey),
  uniqueIndex("organization_invitations_pending_email_unique").on(table.organizationId, sql`lower(${table.email})`).where(sql`${table.status} = 'pending'`), index("organization_invitations_org_status_idx").on(table.organizationId, table.status, table.createdAt), index("organization_invitations_rate_limit_idx").on(table.organizationId, table.invitedBy, table.createdAt),
  check("organization_invitations_id_format", sql`${table.id} ~ '^oin_[a-z0-9_-]{6,64}$'`), check("organization_invitations_expiry", sql`${table.expiresAt} > ${table.createdAt}`), check("organization_invitations_resend_limit", sql`${table.resendCount} between 0 and 10`),check("organization_invitations_operator_source",sql`${table.invitedBy} is not null or ${table.idempotencyKey} like 'operator-provision:%'`),
]);

export const organizationInvitationRoles = pgTable("organization_invitation_roles", {
  invitationId: text("invitation_id").notNull().references(() => organizationInvitations.id, { onDelete: "cascade" }), organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }), roleId: text("role_id").notNull().references(() => roles.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.invitationId, table.roleId] }), foreignKey({ columns: [table.organizationId, table.invitationId], foreignColumns: [organizationInvitations.organizationId, organizationInvitations.id], name: "invitation_roles_same_org_invitation_fk" })]);

export const organizationInvitationLocations = pgTable("organization_invitation_locations", {
  invitationId: text("invitation_id").notNull().references(() => organizationInvitations.id, { onDelete: "cascade" }), organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }), locationId: text("location_id").notNull().references(() => locations.id, { onDelete: "cascade" }),
}, (table) => [primaryKey({ columns: [table.invitationId, table.locationId] }), foreignKey({ columns: [table.organizationId, table.invitationId], foreignColumns: [organizationInvitations.organizationId, organizationInvitations.id], name: "invitation_locations_same_org_invitation_fk" }), foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "invitation_locations_same_org_location_fk" })]);

export const customers = pgTable(
  "customers",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    locationId: text("location_id").references(() => locations.id, {
      onDelete: "set null",
    }),
    displayName: text("display_name").notNull(),
    firstName: text("first_name"),
    lastName: text("last_name"),
    email: text("email"),
    normalizedEmail: text("normalized_email"),
    phone: text("phone"),
    normalizedPhone: text("normalized_phone"),
    postalCode: text("postal_code"),
    city: text("city"),
    regionCode: text("region_code"),
    countryCode: text("country_code").default("US"),
    status: customerStatusEnum("status").default("active").notNull(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    index("customers_organization_idx").on(table.organizationId),
    uniqueIndex("customers_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    index("customers_organization_location_idx").on(
      table.organizationId,
      table.locationId,
    ),
    index("customers_organization_email_idx").on(
      table.organizationId,
      table.normalizedEmail,
    ),
    index("customers_organization_phone_idx").on(
      table.organizationId,
      table.normalizedPhone,
    ),
    index("customers_organization_postal_idx").on(
      table.organizationId,
      table.postalCode,
    ),
    index("customers_organization_name_search_idx").on(
      table.organizationId,
      sql`lower(${table.displayName}) text_pattern_ops`,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "customers_same_organization_location_fk",
    }),
    check("customers_id_format", sql`${table.id} ~ '^cus_[a-z0-9_-]{6,64}$'`),
    check("customers_postal_code_length", sql`${table.postalCode} is null or char_length(trim(${table.postalCode})) between 3 and 16`),
    check("customers_country_code_format", sql`${table.countryCode} is null or ${table.countryCode} ~ '^[A-Z]{2}$'`),
  ],
);

export const customerMarketingAudiences = pgTable("customer_marketing_audiences", {
  audienceId: text("audience_id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "cascade" }),
  locationId: text("location_id"),
  scope: text("scope").default("location").notNull(),
  audienceKey: text("audience_key").notNull(),
  version: integer("version").default(1).notNull(),
  rule: jsonb("rule").$type<Record<string, unknown>>().notNull(),
  active: boolean("active").default(true).notNull(),
  createdBy: text("created_by"),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("customer_marketing_audiences_org_id_unique").on(table.organizationId, table.audienceId),
  uniqueIndex("customer_marketing_audiences_org_key_version_unique").on(table.organizationId, table.audienceKey, table.version),
  index("customer_marketing_audiences_org_active_idx").on(table.organizationId, table.active),
  index("customer_marketing_audiences_org_location_idx").on(table.organizationId, table.locationId, table.active),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "customer_marketing_audiences_location_fk" }).onDelete("restrict"),
  foreignKey({ columns: [table.organizationId, table.createdBy], foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId], name: "customer_marketing_audiences_creator_membership_fk" }).onDelete("restrict"),
  check("customer_marketing_audiences_id_format", sql`${table.audienceId} ~ '^aud_[a-z0-9_-]{6,64}$'`),
  check("customer_marketing_audiences_version_positive", sql`${table.version} > 0`),
  check("customer_marketing_audiences_scope_check", sql`(${table.scope}='location' and ${table.locationId} is not null) or (${table.scope}='organization' and ${table.locationId} is null)`),
  pgPolicy("customer_marketing_audiences_current_tenant", {
    for: "all",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
]).enableRLS();

export const customerMarketingAudienceMembers = pgTable("customer_marketing_audience_members", {
  membershipId: text("membership_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  audienceId: text("audience_id").notNull(),
  customerId: text("customer_id").notNull(),
  ruleVersion: integer("rule_version").notNull(),
  evaluatedAt: timestamp("evaluated_at", { withTimezone: true }).defaultNow().notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("customer_marketing_audience_members_org_audience_customer_unique").on(table.organizationId, table.audienceId, table.customerId),
  index("customer_marketing_audience_members_org_customer_idx").on(table.organizationId, table.customerId),
  foreignKey({ columns: [table.organizationId, table.audienceId], foreignColumns: [customerMarketingAudiences.organizationId, customerMarketingAudiences.audienceId], name: "customer_marketing_audience_members_same_org_audience_fk" }).onDelete("cascade"),
  foreignKey({ columns: [table.organizationId, table.customerId], foreignColumns: [customers.organizationId, customers.id], name: "customer_marketing_audience_members_same_org_customer_fk" }).onDelete("cascade"),
  check("customer_marketing_audience_members_id_format", sql`${table.membershipId} ~ '^aem_[a-z0-9_-]{6,64}$'`),
  check("customer_marketing_audience_members_rule_version_positive", sql`${table.ruleVersion} > 0`),
  pgPolicy("customer_marketing_audience_members_current_tenant", {
    for: "all",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
]).enableRLS();

export const leads = pgTable(
  "leads",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    locationId: text("location_id").references(() => locations.id, {
      onDelete: "set null",
    }),
    customerId: text("customer_id")
      .notNull()
      .references(() => customers.id, { onDelete: "restrict" }),
    assignedUserId: text("assigned_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    source: text("source").notNull(),
    sourceDetail: text("source_detail"),
    stage: text("stage").notNull(),
    status: leadStatusEnum("status").default("open").notNull(),
    idempotencyKey: text("idempotency_key"),
    lostReason: text("lost_reason"),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    index("leads_organization_idx").on(table.organizationId),
    uniqueIndex("leads_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    uniqueIndex("leads_organization_customer_id_unique").on(
      table.organizationId,
      table.customerId,
      table.id,
    ),
    index("leads_organization_customer_idx").on(
      table.organizationId,
      table.customerId,
    ),
    index("leads_organization_assignee_idx").on(
      table.organizationId,
      table.assignedUserId,
    ),
    index("leads_organization_created_idx").on(
      table.organizationId,
      table.createdAt,
      table.id,
    ),
    uniqueIndex("leads_organization_idempotency_unique")
      .on(table.organizationId, table.idempotencyKey)
      .where(sql`${table.idempotencyKey} is not null`),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "leads_same_organization_location_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.customerId],
      foreignColumns: [customers.organizationId, customers.id],
      name: "leads_same_organization_customer_fk",
    }),
    check("leads_id_format", sql`${table.id} ~ '^led_[a-z0-9_-]{6,64}$'`),
    check("leads_lost_reason_consistent", sql`(${table.status}='lost')=(${table.lostReason} is not null)`),
    check("leads_lost_reason_length", sql`${table.lostReason} is null or length(trim(${table.lostReason})) between 1 and 1000`),
  ],
);

export const leadStatusEvents=pgTable("lead_status_events",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),leadId:text("lead_id").notNull(),fromStatus:leadStatusEnum("from_status"),toStatus:leadStatusEnum("to_status").notNull(),reason:text("reason"),occurredAt:timestamp("occurred_at",{withTimezone:true}).defaultNow().notNull(),idempotencyKey:text("idempotency_key").notNull(),createdBy:text("created_by").notNull().references(()=>users.id,{onDelete:"restrict"})},(table)=>[uniqueIndex("lead_status_events_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("lead_status_events_idempotency_unique").on(table.organizationId,table.idempotencyKey),index("lead_status_events_lead_time_idx").on(table.organizationId,table.leadId,table.occurredAt),foreignKey({columns:[table.organizationId,table.leadId],foreignColumns:[leads.organizationId,leads.id],name:"lead_status_events_same_lead_fk"}),check("lead_status_events_id_format",sql`${table.id} ~ '^lse_[a-z0-9_-]{6,64}$'`),check("lead_status_events_reason_length",sql`${table.reason} is null or length(trim(${table.reason})) between 1 and 1000`),check("lead_status_events_status_change",sql`${table.fromStatus} is null or ${table.fromStatus}<>${table.toStatus}`)]);

export const aiRecommendationRuns=pgTable("ai_recommendation_runs",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"restrict"}),customerId:text("customer_id").notNull().references(()=>customers.id,{onDelete:"restrict"}),leadId:text("lead_id").references(()=>leads.id,{onDelete:"set null"}),promptVersion:text("prompt_version").notNull(),model:text("model"),status:aiRecommendationStatusEnum("status").default("pending").notNull(),evidence:jsonb("evidence").$type<readonly Record<string,unknown>[]>().notNull(),output:jsonb("output").$type<Record<string,unknown>>(),refusal:text("refusal"),providerResponseId:text("provider_response_id"),inputTokens:integer("input_tokens"),outputTokens:integer("output_tokens"),latencyMs:integer("latency_ms"),failureCode:text("failure_code"),idempotencyKey:text("idempotency_key").notNull(),initiatedBy:text("initiated_by").notNull().references(()=>users.id,{onDelete:"restrict"}),reviewDecision:aiReviewDecisionEnum("review_decision"),reviewNote:text("review_note"),reviewedBy:text("reviewed_by").references(()=>users.id,{onDelete:"set null"}),reviewedAt:timestamp("reviewed_at",{withTimezone:true}),...timestamps,
},(table)=>[
  uniqueIndex("ai_runs_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("ai_runs_organization_idempotency_unique").on(table.organizationId,table.idempotencyKey),uniqueIndex("ai_runs_customer_pending_unique").on(table.organizationId,table.customerId).where(sql`${table.status}='pending'`),index("ai_runs_actor_rate_limit_idx").on(table.organizationId,table.initiatedBy,table.createdAt),index("ai_runs_customer_created_idx").on(table.organizationId,table.customerId,table.createdAt),foreignKey({columns:[table.organizationId,table.customerId,table.leadId],foreignColumns:[leads.organizationId,leads.customerId,leads.id],name:"ai_runs_same_customer_lead_fk"}),check("ai_runs_id_format",sql`${table.id} ~ '^air_[a-z0-9_-]{6,64}$'`),check("ai_runs_latency",sql`${table.latencyMs} is null or ${table.latencyMs}>=0`),
]);

export const vehicles = pgTable(
  "vehicles",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
    vin: text("vin").notNull(),
    year: integer("year").notNull(),
    make: text("make").notNull(),
    model: text("model").notNull(),
    trim: text("trim"),
    exteriorColor: text("exterior_color"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("vehicles_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("vehicles_organization_vin_unique").on(table.organizationId, table.vin),
    index("vehicles_organization_description_idx").on(table.organizationId, table.year, table.make, table.model),
    check("vehicles_id_format", sql`${table.id} ~ '^veh_[a-z0-9_-]{6,64}$'`),
    check("vehicles_vin_format", sql`${table.vin} ~ '^[A-HJ-NPR-Z0-9]{17}$'`),
    check("vehicles_year_range", sql`${table.year} between 1886 and 2200`),
  ],
);

export const vehicleCatalogReleases=pgTable("vehicle_catalog_releases",{id:text("id").primaryKey(),sourceSystem:text("source_system").notNull(),sourceDataset:text("source_dataset").notNull(),sourceRevision:text("source_revision").notNull(),manifestSha256:text("manifest_sha256").notNull(),manifest:jsonb("manifest").$type<Record<string,unknown>>().notNull(),status:text("status").default("staged").notNull(),recordCounts:jsonb("record_counts").$type<Record<string,number>>().default({}).notNull(),startedAt:timestamp("started_at",{withTimezone:true}).defaultNow().notNull(),completedAt:timestamp("completed_at",{withTimezone:true}),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()},(table)=>[uniqueIndex("vehicle_catalog_releases_source_revision_unique").on(table.sourceSystem,table.sourceDataset,table.sourceRevision),uniqueIndex("vehicle_catalog_releases_manifest_unique").on(table.manifestSha256),check("vehicle_catalog_releases_id_format",sql`${table.id} ~ '^vcr_[a-z0-9_-]{6,64}$'`),check("vehicle_catalog_releases_sha256",sql`${table.manifestSha256} ~ '^[a-f0-9]{64}$'`),check("vehicle_catalog_releases_status",sql`${table.status} in ('staged','accepted','rejected','superseded')`)]);

const catalogProvenance={releaseId:text("release_id").notNull().references(()=>vehicleCatalogReleases.id,{onDelete:"restrict"}),sourceSystem:text("source_system").notNull(),sourceRecordId:text("source_record_id"),contentSha256:text("content_sha256").notNull(),...timestamps};

export const vehicleCatalogMakes=pgTable("vehicle_catalog_makes",{id:text("id").primaryKey(),stableKey:text("stable_key").notNull(),name:text("name").notNull(),status:text("status").default("active").notNull(),...catalogProvenance},(table)=>[uniqueIndex("vehicle_catalog_makes_stable_key_unique").on(table.stableKey),check("vehicle_catalog_makes_id_format",sql`${table.id} ~ '^vma_[a-f0-9]{32}$'`)]);
export const vehicleCatalogModels=pgTable("vehicle_catalog_models",{id:text("id").primaryKey(),makeId:text("make_id").notNull().references(()=>vehicleCatalogMakes.id,{onDelete:"restrict"}),stableKey:text("stable_key").notNull(),name:text("name").notNull(),vehicleClass:text("vehicle_class"),status:text("status").default("active").notNull(),...catalogProvenance},(table)=>[uniqueIndex("vehicle_catalog_models_stable_key_unique").on(table.stableKey),index("vehicle_catalog_models_make_idx").on(table.makeId,table.name),check("vehicle_catalog_models_id_format",sql`${table.id} ~ '^vmo_[a-f0-9]{32}$'`)]);
export const vehicleCatalogModelYears=pgTable("vehicle_catalog_model_years",{id:text("id").primaryKey(),modelId:text("model_id").notNull().references(()=>vehicleCatalogModels.id,{onDelete:"restrict"}),stableKey:text("stable_key").notNull(),year:integer("year").notNull(),generation:text("generation"),readiness:text("readiness").default("needs-review").notNull(),...catalogProvenance},(table)=>[uniqueIndex("vehicle_catalog_model_years_stable_key_unique").on(table.stableKey),uniqueIndex("vehicle_catalog_model_years_model_year_unique").on(table.modelId,table.year),check("vehicle_catalog_model_years_id_format",sql`${table.id} ~ '^vmy_[a-f0-9]{32}$'`)]);
export const vehicleCatalogTrims=pgTable("vehicle_catalog_trims",{id:text("id").primaryKey(),modelYearId:text("model_year_id").notNull().references(()=>vehicleCatalogModelYears.id,{onDelete:"restrict"}),stableKey:text("stable_key").notNull(),name:text("name").notNull(),badge:text("badge"),readiness:text("readiness").default("needs-review").notNull(),...catalogProvenance},(table)=>[uniqueIndex("vehicle_catalog_trims_stable_key_unique").on(table.stableKey),index("vehicle_catalog_trims_model_year_idx").on(table.modelYearId,table.name),check("vehicle_catalog_trims_id_format",sql`${table.id} ~ '^vtr_[a-f0-9]{32}$'`)]);
export const vehicleCatalogConfigurations=pgTable("vehicle_catalog_configurations",{id:text("id").primaryKey(),trimId:text("trim_id").notNull().references(()=>vehicleCatalogTrims.id,{onDelete:"restrict"}),stableKey:text("stable_key").notNull(),name:text("name").notNull(),drivetrain:text("drivetrain"),powertrain:text("powertrain"),engine:text("engine"),transmission:text("transmission"),bodyStyle:text("body_style"),seatCount:integer("seat_count"),readiness:text("readiness").default("needs-review").notNull(),...catalogProvenance},(table)=>[uniqueIndex("vehicle_catalog_configurations_stable_key_unique").on(table.stableKey),index("vehicle_catalog_configurations_trim_idx").on(table.trimId,table.readiness),check("vehicle_catalog_configurations_id_format",sql`${table.id} ~ '^vcf_[a-f0-9]{32}$'`)]);
export const vehicleCatalogAttributes=pgTable("vehicle_catalog_attributes",{id:text("id").primaryKey(),stableKey:text("stable_key").notNull(),kind:text("kind").notNull(),name:text("name").notNull(),value:text("value"),unit:text("unit"),readiness:text("readiness").default("needs-review").notNull(),metadata:jsonb("metadata").$type<Record<string,unknown>>().default({}).notNull(),...catalogProvenance},(table)=>[uniqueIndex("vehicle_catalog_attributes_stable_key_unique").on(table.stableKey),index("vehicle_catalog_attributes_kind_name_idx").on(table.kind,table.name),check("vehicle_catalog_attributes_id_format",sql`${table.id} ~ '^vca_[a-f0-9]{32}$'`)]);
export const vehicleCatalogConfigurationAttributes=pgTable("vehicle_catalog_configuration_attributes",{configurationId:text("configuration_id").notNull().references(()=>vehicleCatalogConfigurations.id,{onDelete:"cascade"}),attributeId:text("attribute_id").notNull().references(()=>vehicleCatalogAttributes.id,{onDelete:"restrict"}),relationship:text("relationship").default("standard").notNull(),conditions:jsonb("conditions").$type<Record<string,unknown>>().default({}).notNull(),releaseId:text("release_id").notNull().references(()=>vehicleCatalogReleases.id,{onDelete:"restrict"}),sourceRecordId:text("source_record_id"),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()},(table)=>[primaryKey({columns:[table.configurationId,table.attributeId],name:"vehicle_catalog_configuration_attributes_pk"}),index("vehicle_catalog_configuration_attributes_attribute_idx").on(table.attributeId,table.configurationId)]);
export const vehicleCatalogMatches=pgTable("vehicle_catalog_matches",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),vehicleId:text("vehicle_id").notNull(),configurationId:text("configuration_id").notNull().references(()=>vehicleCatalogConfigurations.id,{onDelete:"restrict"}),status:text("status").default("proposed").notNull(),evidence:jsonb("evidence").$type<readonly Record<string,unknown>[]>().default([]).notNull(),source:text("source").notNull(),matchedBy:text("matched_by").references(()=>users.id,{onDelete:"set null"}),matchedAt:timestamp("matched_at",{withTimezone:true}).defaultNow().notNull(),supersededAt:timestamp("superseded_at",{withTimezone:true}),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull()},(table)=>[uniqueIndex("vehicle_catalog_matches_org_id_unique").on(table.organizationId,table.id),uniqueIndex("vehicle_catalog_matches_one_verified").on(table.organizationId,table.vehicleId).where(sql`${table.status}='verified'`),index("vehicle_catalog_matches_configuration_idx").on(table.configurationId,table.status),foreignKey({columns:[table.organizationId,table.vehicleId],foreignColumns:[vehicles.organizationId,vehicles.id],name:"vehicle_catalog_matches_same_vehicle_fk"}),check("vehicle_catalog_matches_id_format",sql`${table.id} ~ '^vcm_[a-z0-9_-]{6,64}$'`)]);

export const inventoryUnits = pgTable(
  "inventory_units",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    locationId: text("location_id").notNull(),
    vehicleId: text("vehicle_id").notNull(),
    stockNumber: text("stock_number").notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    status: inventoryStatusEnum("status").default("available").notNull(),
    listPriceCents: integer("list_price_cents"),
    acquiredAt: timestamp("acquired_at", { withTimezone: true }),
    soldAt: timestamp("sold_at", { withTimezone: true }),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("inventory_units_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("inventory_units_org_location_id_unique").on(table.organizationId, table.locationId, table.id),
    uniqueIndex("inventory_units_organization_vehicle_id_unique").on(table.organizationId, table.vehicleId, table.id),
    uniqueIndex("inventory_units_organization_location_vehicle_id_unique").on(table.organizationId, table.locationId, table.vehicleId, table.id),
    uniqueIndex("inventory_units_organization_stock_unique").on(table.organizationId, table.stockNumber),
    uniqueIndex("inventory_units_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    uniqueIndex("inventory_units_active_vehicle_unique").on(table.organizationId, table.vehicleId)
      .where(sql`${table.status} in ('available', 'hold')`),
    index("inventory_units_location_status_idx").on(table.organizationId, table.locationId, table.status),
    foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "inventory_units_same_organization_location_fk" }),
    foreignKey({ columns: [table.organizationId, table.vehicleId], foreignColumns: [vehicles.organizationId, vehicles.id], name: "inventory_units_same_organization_vehicle_fk" }),
    check("inventory_units_id_format", sql`${table.id} ~ '^inv_[a-z0-9_-]{6,64}$'`),
    check("inventory_units_price_nonnegative", sql`${table.listPriceCents} is null or ${table.listPriceCents} >= 0`),
    check("inventory_units_sold_consistency", sql`${table.status} <> 'sold' or ${table.soldAt} is not null`),
  ],
);

export const inventoryUnitEvents=pgTable("inventory_unit_events",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),inventoryUnitId:text("inventory_unit_id").notNull(),kind:text("kind").notNull(),fromStatus:inventoryStatusEnum("from_status"),toStatus:inventoryStatusEnum("to_status").notNull(),oldPriceCents:integer("old_price_cents"),newPriceCents:integer("new_price_cents"),reason:text("reason"),occurredAt:timestamp("occurred_at",{withTimezone:true}).defaultNow().notNull(),idempotencyKey:text("idempotency_key").notNull(),createdBy:text("created_by").notNull().references(()=>users.id,{onDelete:"restrict"})},(table)=>[uniqueIndex("inventory_unit_events_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("inventory_unit_events_idempotency_unique").on(table.organizationId,table.idempotencyKey),index("inventory_unit_events_inventory_time_idx").on(table.organizationId,table.inventoryUnitId,table.occurredAt),foreignKey({columns:[table.organizationId,table.inventoryUnitId],foreignColumns:[inventoryUnits.organizationId,inventoryUnits.id],name:"inventory_unit_events_same_inventory_fk"}),check("inventory_unit_events_id_format",sql`${table.id} ~ '^iue_[a-z0-9_-]{6,64}$'`),check("inventory_unit_events_kind",sql`${table.kind} in ('created','pricing','status')`),check("inventory_unit_events_price_nonnegative",sql`(${table.oldPriceCents} is null or ${table.oldPriceCents}>=0) and (${table.newPriceCents} is null or ${table.newPriceCents}>=0)`),check("inventory_unit_events_reason_length",sql`${table.reason} is null or length(trim(${table.reason})) between 1 and 1000`)]);

/** Operational channel registry, intentionally separate from governed catalog tables. */
export const vehicleListings = pgTable("vehicle_listings", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), inventoryUnitId: text("inventory_unit_id").notNull(), channel: text("channel").notNull(), listingUrl: text("listing_url"), externalListingId: text("external_listing_id"), status: text("status").default("Unknown").notNull(), managementMode: text("management_mode").notNull(), responsibleSalesperson: text("responsible_salesperson"), lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }), removalTaskStatus: text("removal_task_status").default("Not Needed").notNull(), notes: text("notes"), ...timestamps,
}, (table) => [uniqueIndex("vehicle_listings_organization_id_unique").on(table.organizationId, table.id), uniqueIndex("vehicle_listings_inventory_channel_external_unique").on(table.organizationId, table.inventoryUnitId, table.channel, table.externalListingId), index("vehicle_listings_inventory_status_idx").on(table.organizationId, table.inventoryUnitId, table.status), foreignKey({ columns: [table.organizationId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.id], name: "vehicle_listings_same_inventory_fk" }), check("vehicle_listings_id_format", sql`${table.id} ~ '^lst_[a-z0-9_-]{6,64}$'`), check("vehicle_listings_status", sql`${table.status} in ('Active','Paused','Removed','Unknown')`), check("vehicle_listings_management_mode", sql`${table.managementMode} in ('Authorized Integration','Manual')`), check("vehicle_listings_removal_task_status", sql`${table.removalTaskStatus} in ('Not Needed','Open','Completed')`)]);

export const inventoryUnitMedia = pgTable("inventory_unit_media", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id").notNull(),
  vehicleId: text("vehicle_id").notNull(),
  inventoryUnitId: text("inventory_unit_id").notNull(),
  provider: text("provider").notNull(),
  providerAssetId: text("provider_asset_id").notNull(),
  deliveryUrl: text("delivery_url").notNull(),
  contentType: text("content_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  sha256: text("sha256").notNull(),
  width: integer("width").notNull(),
  height: integer("height").notNull(),
  altText: text("alt_text").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  sourceType: text("source_type").default("actual").notNull(),
  mediaType: text("media_type").default("image").notNull(),
  originalFilename: text("original_filename"),
  isPrimary: boolean("is_primary").default(false).notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }).notNull(),
  verifiedBy: text("verified_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  status: text("status").default("active").notNull(),
  removedAt: timestamp("removed_at", { withTimezone: true }),
  removedBy: text("removed_by").references(() => users.id, { onDelete: "restrict" }),
  removalReason: text("removal_reason"),
  ...timestamps,
}, (table) => [
  uniqueIndex("inventory_unit_media_organization_id_unique").on(table.organizationId, table.id),
  uniqueIndex("inventory_unit_media_provider_asset_unique").on(table.organizationId, table.provider, table.providerAssetId),
  index("inventory_unit_media_inventory_order_idx").on(table.organizationId, table.inventoryUnitId, table.status, table.sortOrder),
  uniqueIndex("inventory_unit_media_one_primary_active").on(table.organizationId, table.inventoryUnitId).where(sql`${table.status}='active' and ${table.isPrimary}=true`),
  foreignKey({ columns: [table.organizationId, table.locationId, table.vehicleId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.locationId, inventoryUnits.vehicleId, inventoryUnits.id], name: "inventory_unit_media_exact_unit_fk" }),
  check("inventory_unit_media_id_format", sql`${table.id} ~ '^ima_[a-z0-9_-]{6,64}$'`),
  check("inventory_unit_media_provider_format", sql`${table.provider} ~ '^[a-z0-9][a-z0-9_-]{1,63}$'`),
  check("inventory_unit_media_content_type", sql`${table.contentType} in ('image/jpeg','image/png','image/webp')`),
  check("inventory_unit_media_delivery_url", sql`${table.deliveryUrl} ~ '^https://[^[:space:]]+$'`),
  check("inventory_unit_media_sha256", sql`${table.sha256} ~ '^[a-f0-9]{64}$'`),
  check("inventory_unit_media_dimensions", sql`${table.byteSize} between 1 and 52428800 and ${table.width} between 1 and 20000 and ${table.height} between 1 and 20000`),
  check("inventory_unit_media_alt_text", sql`length(trim(${table.altText})) between 1 and 300`),
  check("inventory_unit_media_source_type", sql`${table.sourceType} in ('actual','cgi-reference','oem-reference')`),
  check("inventory_unit_media_media_type", sql`${table.mediaType} = 'image'`),
  check("inventory_unit_media_original_filename", sql`${table.originalFilename} is null or length(trim(${table.originalFilename})) between 1 and 255`),
  check("inventory_unit_media_sort_order", sql`${table.sortOrder} between 0 and 1000`),
  check("inventory_unit_media_status", sql`${table.status} in ('active','removed')`),
  check("inventory_unit_media_removal_consistency", sql`(${table.status}='removed')=(${table.removedAt} is not null and ${table.removedBy} is not null and ${table.removalReason} is not null)`),
  check("inventory_unit_media_removal_reason", sql`${table.removalReason} is null or length(trim(${table.removalReason})) between 1 and 500`),
]);

export const inventoryMediaUploads = pgTable("inventory_media_uploads", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id").notNull(),
  vehicleId: text("vehicle_id").notNull(),
  inventoryUnitId: text("inventory_unit_id").notNull(),
  objectKey: text("object_key").notNull(),
  originalFilename: text("original_filename").notNull(),
  contentType: text("content_type").notNull(),
  expectedByteSize: integer("expected_byte_size").notNull(),
  altText: text("alt_text").notNull(),
  status: text("status").default("pending").notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  completedAt: timestamp("completed_at", { withTimezone: true }),
  mediaId: text("media_id"),
  idempotencyKey: text("idempotency_key").notNull(),
  initiatedBy: text("initiated_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  ...timestamps,
}, (table) => [
  uniqueIndex("inventory_media_uploads_organization_id_unique").on(table.organizationId, table.id),
  uniqueIndex("inventory_media_uploads_object_key_unique").on(table.objectKey),
  uniqueIndex("inventory_media_uploads_idempotency_unique").on(table.organizationId, table.idempotencyKey),
  index("inventory_media_uploads_pending_idx").on(table.organizationId, table.inventoryUnitId, table.status, table.expiresAt),
  foreignKey({ columns: [table.organizationId, table.locationId, table.vehicleId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.locationId, inventoryUnits.vehicleId, inventoryUnits.id], name: "inventory_media_uploads_exact_unit_fk" }),
  foreignKey({ columns: [table.organizationId, table.mediaId], foreignColumns: [inventoryUnitMedia.organizationId, inventoryUnitMedia.id], name: "inventory_media_uploads_same_media_fk" }),
  check("inventory_media_uploads_id_format", sql`${table.id} ~ '^imu_[a-z0-9_-]{6,64}$'`),
  check("inventory_media_uploads_object_key", sql`${table.objectKey} ~ '^organizations/org_[a-z0-9_-]{6,64}/inventory/inv_[a-z0-9_-]{6,64}/[a-z0-9_-]{16,80}\\.(jpg|png|webp)$'`),
  check("inventory_media_uploads_filename", sql`length(trim(${table.originalFilename})) between 1 and 255`),
  check("inventory_media_uploads_content_type", sql`${table.contentType} in ('image/jpeg','image/png','image/webp')`),
  check("inventory_media_uploads_byte_size", sql`${table.expectedByteSize} between 1 and 20971520`),
  check("inventory_media_uploads_alt_text", sql`length(trim(${table.altText})) between 1 and 300`),
  check("inventory_media_uploads_status", sql`${table.status} in ('pending','completed','expired','failed')`),
  check("inventory_media_uploads_completion", sql`(${table.status}='completed')=(${table.completedAt} is not null and ${table.mediaId} is not null)`),
  check("inventory_media_uploads_expiry", sql`${table.expiresAt}>${table.createdAt}`),
]);

export const leadVehicleInterests = pgTable(
  "lead_vehicle_interests",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    customerId: text("customer_id").notNull(),
    leadId: text("lead_id").notNull(),
    vehicleId: text("vehicle_id").notNull(),
    role: vehicleInterestRoleEnum("role").notNull(),
    status: vehicleInterestStatusEnum("status").default("active").notNull(),
    priority: integer("priority").default(0).notNull(),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("vehicle_interests_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("vehicle_interests_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    uniqueIndex("vehicle_interests_active_role_unique").on(table.organizationId, table.leadId, table.role, table.priority).where(sql`${table.status} = 'active'`),
    index("vehicle_interests_customer_idx").on(table.organizationId, table.customerId, table.status),
    foreignKey({ columns: [table.organizationId, table.customerId, table.leadId], foreignColumns: [leads.organizationId, leads.customerId, leads.id], name: "vehicle_interests_same_lead_customer_fk" }),
    foreignKey({ columns: [table.organizationId, table.vehicleId], foreignColumns: [vehicles.organizationId, vehicles.id], name: "vehicle_interests_same_organization_vehicle_fk" }),
    check("vehicle_interests_id_format", sql`${table.id} ~ '^vhi_[a-z0-9_-]{6,64}$'`),
    check("vehicle_interests_priority_nonnegative", sql`${table.priority} >= 0`),
    check("vehicle_interests_notes_length", sql`${table.notes} is null or char_length(${table.notes}) <= 1000`),
  ],
);

export const deals = pgTable(
  "deals",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), locationId: text("location_id").notNull(),
    customerId: text("customer_id").notNull(), leadId: text("lead_id").notNull(), appointmentId: text("appointment_id"), showroomVisitId: text("showroom_visit_id"), primaryVehicleId: text("primary_vehicle_id").notNull(),
    inventoryUnitId: text("inventory_unit_id"), ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "set null" }),
    dealNumber: text("deal_number").notNull(), status: dealStatusEnum("status").default("draft").notNull(),
    purchaseType: purchaseTypeEnum("purchase_type"), agreedPriceCents: integer("agreed_price_cents"), acceptedQuoteId: text("accepted_quote_id"), acceptedQuoteVersion: integer("accepted_quote_version"),
    idempotencyKey: text("idempotency_key").notNull(), createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }), ...timestamps,
  },
  (table) => [
    uniqueIndex("deals_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("deals_organization_location_id_unique").on(table.organizationId, table.locationId, table.id),
    uniqueIndex("deals_organization_number_unique").on(table.organizationId, table.dealNumber),
    uniqueIndex("deals_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    uniqueIndex("deals_buying_cycle_unique").on(table.organizationId, table.leadId).where(sql`${table.status} <> 'cancelled'`),
    index("deals_customer_status_idx").on(table.organizationId, table.customerId, table.status),
    index("deals_lead_idx").on(table.organizationId, table.leadId),
    index("deals_appointment_idx").on(table.organizationId, table.appointmentId),
    index("deals_showroom_visit_idx").on(table.organizationId, table.showroomVisitId),
    foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "deals_same_organization_location_fk" }),
    foreignKey({ columns: [table.organizationId, table.customerId, table.leadId], foreignColumns: [leads.organizationId, leads.customerId, leads.id], name: "deals_same_lead_customer_fk" }),
    foreignKey({ columns: [table.organizationId, table.locationId, table.customerId, table.leadId, table.appointmentId], foreignColumns: [appointments.organizationId, appointments.locationId, appointments.customerId, appointments.leadId, appointments.id], name: "deals_same_journey_appointment_fk" }),
    foreignKey({ columns: [table.organizationId, table.locationId, table.customerId, table.leadId, table.appointmentId, table.showroomVisitId], foreignColumns: [showroomVisits.organizationId, showroomVisits.locationId, showroomVisits.customerId, showroomVisits.leadId, showroomVisits.appointmentId, showroomVisits.id], name: "deals_same_journey_visit_fk" }),
    foreignKey({ columns: [table.organizationId, table.primaryVehicleId], foreignColumns: [vehicles.organizationId, vehicles.id], name: "deals_same_organization_vehicle_fk" }),
    foreignKey({ columns: [table.organizationId, table.locationId, table.primaryVehicleId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.locationId, inventoryUnits.vehicleId, inventoryUnits.id], name: "deals_inventory_matches_location_vehicle_fk" }),
    check("deals_id_format", sql`${table.id} ~ '^dea_[a-z0-9_-]{6,64}$'`),
    check("deals_number_format", sql`${table.dealNumber} ~ '^DF-[A-Z0-9]{8}$'`),
    check("deals_price_nonnegative", sql`${table.agreedPriceCents} is null or ${table.agreedPriceCents} >= 0`),
    check("deals_quote_binding_complete", sql`(${table.acceptedQuoteId} is null) = (${table.acceptedQuoteVersion} is null)`),
    check("deals_quote_required_after_contract", sql`${table.status} not in ('contracted','delivered') or ${table.acceptedQuoteId} is not null`),
  ],
);

export const dealStatusEvents = pgTable(
  "deal_status_events",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), dealId: text("deal_id").notNull(),
    fromStatus: dealStatusEnum("from_status"), toStatus: dealStatusEnum("to_status").notNull(), reason: text("reason"),
    idempotencyKey: text("idempotency_key").notNull(), occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("deal_status_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("deal_status_events_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("deal_status_events_deal_time_idx").on(table.organizationId, table.dealId, table.occurredAt),
    foreignKey({ columns: [table.organizationId, table.dealId], foreignColumns: [deals.organizationId, deals.id], name: "deal_status_events_same_organization_deal_fk" }),
    check("deal_status_events_id_format", sql`${table.id} ~ '^dst_[a-z0-9_-]{6,64}$'`),
    check("deal_status_events_changed", sql`${table.fromStatus} is null or ${table.fromStatus} <> ${table.toStatus}`),
    check("deal_status_events_reason_length", sql`${table.reason} is null or char_length(${table.reason}) <= 1000`),
  ],
);

export const dealQuotes = pgTable(
  "deal_quotes",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), dealId: text("deal_id").notNull(),
    version: integer("version").notNull(), status: quoteStatusEnum("status").default("draft").notNull(),
    purchaseType: purchaseTypeEnum("purchase_type").notNull(),
    currency: text("currency").default("USD").notNull(), subtotalCents: integer("subtotal_cents").notNull(),
    feeCents: integer("fee_cents").notNull(), taxCents: integer("tax_cents").notNull(), discountCents: integer("discount_cents").notNull(),
    totalCents: integer("total_cents").notNull(), expiresAt: timestamp("expires_at", { withTimezone: true }),
    presentedAt: timestamp("presented_at", { withTimezone: true }), acceptedAt: timestamp("accepted_at", { withTimezone: true }),
    idempotencyKey: text("idempotency_key").notNull(), createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }), ...timestamps,
  },
  (table) => [
    uniqueIndex("deal_quotes_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("deal_quotes_org_id_version_unique").on(table.organizationId, table.id, table.version),
    uniqueIndex("deal_quotes_deal_version_unique").on(table.organizationId, table.dealId, table.version),
    uniqueIndex("deal_quotes_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    uniqueIndex("deal_quotes_one_accepted_unique").on(table.organizationId, table.dealId).where(sql`${table.status} = 'accepted'`),
    index("deal_quotes_deal_status_idx").on(table.organizationId, table.dealId, table.status),
    foreignKey({ columns: [table.organizationId, table.dealId], foreignColumns: [deals.organizationId, deals.id], name: "deal_quotes_same_organization_deal_fk" }),
    check("deal_quotes_id_format", sql`${table.id} ~ '^quo_[a-z0-9_-]{6,64}$'`),
    check("deal_quotes_version_positive", sql`${table.version} > 0`),
    check("deal_quotes_currency_format", sql`${table.currency} ~ '^[A-Z]{3}$'`),
    check("deal_quotes_totals_consistent", sql`${table.totalCents} = ${table.subtotalCents} + ${table.feeCents} + ${table.taxCents} + ${table.discountCents}`),
    check("deal_quotes_nonnegative_total", sql`${table.subtotalCents} >= 0 and ${table.feeCents} >= 0 and ${table.taxCents} >= 0 and ${table.discountCents} <= 0 and ${table.totalCents} >= 0`),
  ],
);

export const dealQuoteLines = pgTable(
  "deal_quote_lines",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), quoteId: text("quote_id").notNull(),
    position: integer("position").notNull(), category: quoteLineCategoryEnum("category").notNull(), description: text("description").notNull(),
    quantity: integer("quantity").default(1).notNull(), unitAmountCents: integer("unit_amount_cents").notNull(), totalCents: integer("total_cents").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("deal_quote_lines_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("deal_quote_lines_org_quote_id_unique").on(table.organizationId, table.quoteId, table.id),
    uniqueIndex("deal_quote_lines_quote_position_unique").on(table.organizationId, table.quoteId, table.position),
    foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "deal_quote_lines_same_organization_quote_fk" }),
    check("deal_quote_lines_id_format", sql`${table.id} ~ '^qli_[a-z0-9_-]{6,64}$'`),
    check("deal_quote_lines_position_nonnegative", sql`${table.position} >= 0`),
    check("deal_quote_lines_quantity_positive", sql`${table.quantity} > 0`),
    check("deal_quote_lines_total_consistent", sql`${table.totalCents} = ${table.quantity} * ${table.unitAmountCents}`),
    check("deal_quote_lines_sign", sql`(${table.category} = 'discount' and ${table.unitAmountCents} <= 0) or (${table.category} <> 'discount' and ${table.unitAmountCents} >= 0)`),
    check("deal_quote_lines_description_length", sql`char_length(${table.description}) between 1 and 500`),
  ],
);

export const dealQuoteStatusEvents = pgTable(
  "deal_quote_status_events",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), quoteId: text("quote_id").notNull(),
    fromStatus: quoteStatusEnum("from_status"), toStatus: quoteStatusEnum("to_status").notNull(), reason: text("reason"),
    idempotencyKey: text("idempotency_key").notNull(), occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  },
  (table) => [
    uniqueIndex("quote_status_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("quote_status_events_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("quote_status_events_quote_time_idx").on(table.organizationId, table.quoteId, table.occurredAt),
    foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_status_events_same_organization_quote_fk" }),
    check("quote_status_events_id_format", sql`${table.id} ~ '^qst_[a-z0-9_-]{6,64}$'`),
    check("quote_status_events_changed", sql`${table.fromStatus} is null or ${table.fromStatus} <> ${table.toStatus}`),
    check("quote_status_events_reason_length", sql`${table.reason} is null or char_length(${table.reason}) <= 1000`),
  ],
);

export const dealDocumentRequirements = pgTable(
  "deal_document_requirements",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), locationId: text("location_id").notNull(), dealId: text("deal_id").notNull(),
    quoteId: text("quote_id").notNull(), quoteVersion: integer("quote_version").notNull(), documentType: text("document_type").notNull(), documentVersion: integer("document_version").notNull(),
    provenance: text("provenance").notNull(), sourceType: text("source_type").default("external-reference").notNull(), status: text("status").default("pending").notNull(), required: boolean("required").default(true).notNull(), waiverAllowed: boolean("waiver_allowed").default(false).notNull(),
    templateId: text("template_id"), templateVersion: integer("template_version"), externalReference: text("external_reference"), idempotencyKey: text("idempotency_key").notNull(),
    completedBy: text("completed_by").references(() => users.id, { onDelete: "set null" }), completedAt: timestamp("completed_at", { withTimezone: true }),
    waivedBy: text("waived_by").references(() => users.id, { onDelete: "set null" }), waivedAt: timestamp("waived_at", { withTimezone: true }), waiverReason: text("waiver_reason"),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("deal_document_requirements_org_id_unique").on(table.organizationId, table.id),
    uniqueIndex("deal_document_requirements_version_unique").on(table.organizationId, table.dealId, table.documentType, table.documentVersion),
    uniqueIndex("deal_document_requirements_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("deal_document_requirements_readiness_idx").on(table.organizationId, table.dealId, table.required, table.status),
    foreignKey({ columns: [table.organizationId, table.locationId, table.dealId], foreignColumns: [deals.organizationId, deals.locationId, deals.id], name: "deal_document_requirements_deal_fk" }),
    foreignKey({ columns: [table.organizationId, table.quoteId, table.quoteVersion], foreignColumns: [dealQuotes.organizationId, dealQuotes.id, dealQuotes.version], name: "deal_document_requirements_quote_fk" }),
    check("deal_document_requirements_id_format", sql`${table.id} ~ '^ddr_[a-z0-9_-]{6,64}$'`),
    check("deal_document_requirements_status", sql`${table.status} in ('pending','generated','provided','complete','waived','unavailable')`),
    check("deal_document_requirements_versions", sql`${table.quoteVersion}>0 and ${table.documentVersion}>0`),
    check("deal_document_requirements_completion", sql`(${table.status}='complete')=(${table.completedAt} is not null)`),
    check("deal_document_requirements_waiver", sql`(${table.status}='waived')=(${table.waivedAt} is not null) and (${table.status}<>'waived' or (${table.waiverAllowed} and ${table.waiverReason} is not null))`),
  ],
);

export const dealDocumentStatusEvents = pgTable("deal_document_status_events",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),requirementId:text("requirement_id").notNull(),fromStatus:text("from_status"),toStatus:text("to_status").notNull(),reason:text("reason"),occurredAt:timestamp("occurred_at",{withTimezone:true}).defaultNow().notNull(),idempotencyKey:text("idempotency_key").notNull(),createdBy:text("created_by").references(()=>users.id,{onDelete:"set null"}),
},table=>[uniqueIndex("deal_document_status_events_org_id_unique").on(table.organizationId,table.id),uniqueIndex("deal_document_status_events_idempotency_unique").on(table.organizationId,table.idempotencyKey),foreignKey({columns:[table.organizationId,table.requirementId],foreignColumns:[dealDocumentRequirements.organizationId,dealDocumentRequirements.id],name:"deal_document_status_events_requirement_fk"}),check("deal_document_status_events_id_format",sql`${table.id} ~ '^dde_[a-z0-9_-]{6,64}$'`)]);

export const tradeAppraisals = pgTable(
  "trade_appraisals",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), dealId: text("deal_id").notNull(), vehicleId: text("vehicle_id").notNull(),
    version: integer("version").notNull(), status: tradeAppraisalStatusEnum("status").default("draft").notNull(),
    allowanceCents: integer("allowance_cents").notNull(), payoffCents: integer("payoff_cents").notNull(), equityCents: integer("equity_cents").notNull(),
    odometerMiles: integer("odometer_miles"), conditionNotes: text("condition_notes"), lienholder: text("lienholder"),
    expiresAt: timestamp("expires_at", { withTimezone: true }), acquiredInventoryUnitId: text("acquired_inventory_unit_id"),
    idempotencyKey: text("idempotency_key").notNull(), createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }), ...timestamps,
  },
  (table) => [
    uniqueIndex("trade_appraisals_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("trade_appraisals_deal_vehicle_version_unique").on(table.organizationId, table.dealId, table.vehicleId, table.version),
    uniqueIndex("trade_appraisals_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    uniqueIndex("trade_appraisals_one_accepted_unique").on(table.organizationId, table.dealId, table.vehicleId).where(sql`${table.status} in ('accepted','acquired')`),
    foreignKey({ columns: [table.organizationId, table.dealId], foreignColumns: [deals.organizationId, deals.id], name: "trade_appraisals_same_organization_deal_fk" }),
    foreignKey({ columns: [table.organizationId, table.vehicleId], foreignColumns: [vehicles.organizationId, vehicles.id], name: "trade_appraisals_same_organization_vehicle_fk" }),
    foreignKey({ columns: [table.organizationId, table.vehicleId, table.acquiredInventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.vehicleId, inventoryUnits.id], name: "trade_appraisals_inventory_matches_vehicle_fk" }),
    check("trade_appraisals_id_format", sql`${table.id} ~ '^tap_[a-z0-9_-]{6,64}$'`),
    check("trade_appraisals_version_positive", sql`${table.version} > 0`),
    check("trade_appraisals_equity_consistent", sql`${table.equityCents} = ${table.allowanceCents} - ${table.payoffCents}`),
    check("trade_appraisals_amounts_nonnegative", sql`${table.allowanceCents} >= 0 and ${table.payoffCents} >= 0`),
    check("trade_appraisals_odometer_nonnegative", sql`${table.odometerMiles} is null or ${table.odometerMiles} >= 0`),
    check("trade_appraisals_notes_length", sql`${table.conditionNotes} is null or char_length(${table.conditionNotes}) <= 2000`),
  ],
);

export const tradeAppraisalStatusEvents = pgTable(
  "trade_appraisal_status_events",
  { id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), appraisalId: text("appraisal_id").notNull(),
    fromStatus: tradeAppraisalStatusEnum("from_status"), toStatus: tradeAppraisalStatusEnum("to_status").notNull(), reason: text("reason"),
    idempotencyKey: text("idempotency_key").notNull(), occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }) },
  (table) => [uniqueIndex("trade_status_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("trade_status_events_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    foreignKey({ columns: [table.organizationId, table.appraisalId], foreignColumns: [tradeAppraisals.organizationId, tradeAppraisals.id], name: "trade_status_events_same_organization_appraisal_fk" }),
    check("trade_status_events_id_format", sql`${table.id} ~ '^tas_[a-z0-9_-]{6,64}$'`),
    check("trade_status_events_changed", sql`${table.fromStatus} is null or ${table.fromStatus} <> ${table.toStatus}`)],
);

export const dealDeliveries = pgTable(
  "deal_deliveries",
  { id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), locationId: text("location_id").notNull(), dealId: text("deal_id").notNull(),
    status: deliveryStatusEnum("status").default("scheduled").notNull(), startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(), timezone: text("timezone").notNull(), notes: text("notes"), completedAt: timestamp("completed_at", { withTimezone: true }),
    idempotencyKey: text("idempotency_key").notNull(), createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }), ...timestamps },
  (table) => [uniqueIndex("deal_deliveries_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("deal_deliveries_deal_unique").on(table.organizationId, table.dealId),
    uniqueIndex("deal_deliveries_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("deal_deliveries_location_start_idx").on(table.organizationId, table.locationId, table.startsAt),
    foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "deal_deliveries_same_organization_location_fk" }),
    foreignKey({ columns: [table.organizationId, table.locationId, table.dealId], foreignColumns: [deals.organizationId, deals.locationId, deals.id], name: "deal_deliveries_same_location_deal_fk" }),
    check("deal_deliveries_id_format", sql`${table.id} ~ '^dlv_[a-z0-9_-]{6,64}$'`),
    check("deal_deliveries_time_order", sql`${table.endsAt} > ${table.startsAt}`),
    check("deal_deliveries_completion_consistent", sql`(${table.status} = 'completed') = (${table.completedAt} is not null)`),
    check("deal_deliveries_notes_length", sql`${table.notes} is null or char_length(${table.notes}) <= 2000`)],
);

export const dealDeliveryStatusEvents = pgTable(
  "deal_delivery_status_events",
  { id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), deliveryId: text("delivery_id").notNull(),
    fromStatus: deliveryStatusEnum("from_status"), toStatus: deliveryStatusEnum("to_status").notNull(), reason: text("reason"),
    idempotencyKey: text("idempotency_key").notNull(), occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }) },
  (table) => [uniqueIndex("delivery_status_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("delivery_status_events_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    foreignKey({ columns: [table.organizationId, table.deliveryId], foreignColumns: [dealDeliveries.organizationId, dealDeliveries.id], name: "delivery_status_events_same_organization_delivery_fk" }),
    check("delivery_status_events_id_format", sql`${table.id} ~ '^dse_[a-z0-9_-]{6,64}$'`),
    check("delivery_status_events_changed", sql`${table.fromStatus} is null or ${table.fromStatus} <> ${table.toStatus}`)],
);

export const appointments = pgTable(
  "appointments",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    locationId: text("location_id"),
    customerId: text("customer_id").notNull(),
    leadId: text("lead_id"),
    assignedUserId: text("assigned_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    type: text("type").notNull(),
    status: appointmentStatusEnum("status").default("scheduled").notNull(),
    startsAt: timestamp("starts_at", { withTimezone: true }).notNull(),
    endsAt: timestamp("ends_at", { withTimezone: true }).notNull(),
    timezone: text("timezone").notNull(),
    notes: text("notes"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("appointments_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    uniqueIndex("appointments_organization_customer_id_unique").on(table.organizationId,table.customerId,table.id),
    uniqueIndex("appointments_organization_idempotency_unique").on(
      table.organizationId,
      table.idempotencyKey,
    ),
    index("appointments_customer_start_idx").on(
      table.organizationId,
      table.customerId,
      table.startsAt,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "appointments_same_organization_location_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.customerId],
      foreignColumns: [customers.organizationId, customers.id],
      name: "appointments_same_organization_customer_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.leadId],
      foreignColumns: [leads.organizationId, leads.id],
      name: "appointments_same_organization_lead_fk",
    }),
    check("appointments_time_order", sql`${table.endsAt} > ${table.startsAt}`),
    check("appointments_id_format", sql`${table.id} ~ '^apt_[a-z0-9_-]{6,64}$'`),
  ],
);

export const appointmentStatusEvents=pgTable("appointment_status_events",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),appointmentId:text("appointment_id").notNull(),fromStatus:appointmentStatusEnum("from_status"),toStatus:appointmentStatusEnum("to_status").notNull(),reason:text("reason"),occurredAt:timestamp("occurred_at",{withTimezone:true}).defaultNow().notNull(),idempotencyKey:text("idempotency_key").notNull(),createdBy:text("created_by").notNull().references(()=>users.id,{onDelete:"restrict"})},(table)=>[uniqueIndex("appointment_status_events_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("appointment_status_events_idempotency_unique").on(table.organizationId,table.idempotencyKey),index("appointment_status_events_appointment_time_idx").on(table.organizationId,table.appointmentId,table.occurredAt),foreignKey({columns:[table.organizationId,table.appointmentId],foreignColumns:[appointments.organizationId,appointments.id],name:"appointment_status_events_same_appointment_fk"}),check("appointment_status_events_id_format",sql`${table.id} ~ '^ase_[a-z0-9_-]{6,64}$'`),check("appointment_status_events_reason_length",sql`${table.reason} is null or length(trim(${table.reason})) between 1 and 1000`),check("appointment_status_events_status_change",sql`${table.fromStatus} is null or ${table.fromStatus}<>${table.toStatus}`)]);

export const showroomVisits=pgTable("showroom_visits",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),locationId:text("location_id").notNull(),customerId:text("customer_id").notNull(),leadId:text("lead_id"),appointmentId:text("appointment_id"),assignedUserId:text("assigned_user_id").references(()=>users.id,{onDelete:"set null"}),status:showroomVisitStatusEnum("status").default("checked-in").notNull(),purpose:text("purpose").notNull(),arrivedAt:timestamp("arrived_at",{withTimezone:true}).notNull(),startedAt:timestamp("started_at",{withTimezone:true}),completedAt:timestamp("completed_at",{withTimezone:true}),cancelledAt:timestamp("cancelled_at",{withTimezone:true}),outcome:text("outcome"),notes:text("notes"),idempotencyKey:text("idempotency_key").notNull(),createdBy:text("created_by").notNull().references(()=>users.id,{onDelete:"restrict"}),updatedBy:text("updated_by").notNull().references(()=>users.id,{onDelete:"restrict"}),...timestamps,
},(table)=>[uniqueIndex("showroom_visits_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("showroom_visits_idempotency_unique").on(table.organizationId,table.idempotencyKey),uniqueIndex("showroom_visits_customer_active_unique").on(table.organizationId,table.customerId).where(sql`${table.status} in ('checked-in','active')`),index("showroom_visits_location_arrived_idx").on(table.organizationId,table.locationId,table.arrivedAt),foreignKey({columns:[table.organizationId,table.locationId],foreignColumns:[locations.organizationId,locations.id],name:"showroom_visits_same_location_fk"}),foreignKey({columns:[table.organizationId,table.customerId],foreignColumns:[customers.organizationId,customers.id],name:"showroom_visits_same_customer_fk"}),foreignKey({columns:[table.organizationId,table.customerId,table.leadId],foreignColumns:[leads.organizationId,leads.customerId,leads.id],name:"showroom_visits_same_lead_customer_fk"}),foreignKey({columns:[table.organizationId,table.customerId,table.appointmentId],foreignColumns:[appointments.organizationId,appointments.customerId,appointments.id],name:"showroom_visits_same_appointment_customer_fk"}),check("showroom_visits_id_format",sql`${table.id} ~ '^vis_[a-z0-9_-]{6,64}$'`),check("showroom_visits_purpose_length",sql`length(trim(${table.purpose})) between 1 and 200`),check("showroom_visits_notes_length",sql`${table.notes} is null or length(${table.notes})<=2000`),check("showroom_visits_outcome_length",sql`${table.outcome} is null or length(trim(${table.outcome})) between 1 and 500`),check("showroom_visits_state_times",sql`(${table.status} not in ('active','completed') or ${table.startedAt} is not null) and (${table.status}<>'checked-in' or ${table.startedAt} is null) and (${table.status}='completed')=(${table.completedAt} is not null) and (${table.status}='cancelled')=(${table.cancelledAt} is not null)`),check("showroom_visits_completion_outcome",sql`${table.status}<>'completed' or ${table.outcome} is not null`),check("showroom_visits_time_order",sql`(${table.startedAt} is null or ${table.startedAt}>=${table.arrivedAt}) and (${table.completedAt} is null or ${table.completedAt}>=${table.startedAt}) and (${table.cancelledAt} is null or ${table.cancelledAt}>=${table.arrivedAt})`)]);

export const showroomVisitStatusEvents=pgTable("showroom_visit_status_events",{id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),visitId:text("visit_id").notNull(),fromStatus:showroomVisitStatusEnum("from_status"),toStatus:showroomVisitStatusEnum("to_status").notNull(),reason:text("reason"),occurredAt:timestamp("occurred_at",{withTimezone:true}).defaultNow().notNull(),idempotencyKey:text("idempotency_key").notNull(),createdBy:text("created_by").notNull().references(()=>users.id,{onDelete:"restrict"})},(table)=>[uniqueIndex("showroom_visit_events_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("showroom_visit_events_idempotency_unique").on(table.organizationId,table.idempotencyKey),index("showroom_visit_events_visit_time_idx").on(table.organizationId,table.visitId,table.occurredAt),foreignKey({columns:[table.organizationId,table.visitId],foreignColumns:[showroomVisits.organizationId,showroomVisits.id],name:"showroom_visit_events_same_visit_fk"}),check("showroom_visit_events_id_format",sql`${table.id} ~ '^vse_[a-z0-9_-]{6,64}$'`),check("showroom_visit_events_reason_length",sql`${table.reason} is null or length(trim(${table.reason})) between 1 and 1000`),check("showroom_visit_events_status_change",sql`${table.fromStatus} is null or ${table.fromStatus}<>${table.toStatus}`)]);

export const tasks = pgTable(
  "tasks",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    locationId: text("location_id"),
    customerId: text("customer_id").notNull(),
    leadId: text("lead_id"),
    appointmentId: text("appointment_id"),
    assignedUserId: text("assigned_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    title: text("title").notNull(),
    status: taskStatusEnum("status").default("open").notNull(),
    priority: taskPriorityEnum("priority").default("normal").notNull(),
    dueAt: timestamp("due_at", { withTimezone: true }),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("tasks_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("tasks_organization_idempotency_unique").on(
      table.organizationId,
      table.idempotencyKey,
    ),
    index("tasks_assignee_due_idx").on(
      table.organizationId,
      table.assignedUserId,
      table.dueAt,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "tasks_same_organization_location_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.customerId],
      foreignColumns: [customers.organizationId, customers.id],
      name: "tasks_same_organization_customer_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.leadId],
      foreignColumns: [leads.organizationId, leads.id],
      name: "tasks_same_organization_lead_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.appointmentId],
      foreignColumns: [appointments.organizationId, appointments.id],
      name: "tasks_same_organization_appointment_fk",
    }),
    check("tasks_id_format", sql`${table.id} ~ '^tsk_[a-z0-9_-]{6,64}$'`),
    check("tasks_title_length", sql`length(trim(${table.title})) between 1 and 200`),
  ],
);

export const taskStatusEvents = pgTable(
  "task_status_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    taskId: text("task_id").notNull(),
    fromStatus: taskStatusEnum("from_status"),
    toStatus: taskStatusEnum("to_status").notNull(),
    reason: text("reason"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).defaultNow().notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  },
  (table) => [
    uniqueIndex("task_status_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("task_status_events_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("task_status_events_task_time_idx").on(table.organizationId, table.taskId, table.occurredAt),
    foreignKey({ columns: [table.organizationId, table.taskId], foreignColumns: [tasks.organizationId, tasks.id], name: "task_status_events_same_task_fk" }),
    check("task_status_events_id_format", sql`${table.id} ~ '^tse_[a-z0-9_-]{6,64}$'`),
    check("task_status_events_reason_length", sql`${table.reason} is null or length(trim(${table.reason})) between 1 and 1000`),
    check("task_status_events_status_change", sql`${table.fromStatus} is null or ${table.fromStatus} <> ${table.toStatus}`),
  ],
);

export const notifications=pgTable("notifications",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),locationId:text("location_id"),recipientUserId:text("recipient_user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),kind:text("kind").notNull(),title:text("title").notNull(),body:text("body").notNull(),href:text("href").notNull(),sourceType:text("source_type").notNull(),sourceId:text("source_id").notNull(),dedupeKey:text("dedupe_key").notNull(),readAt:timestamp("read_at",{withTimezone:true}),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),
},table=>[uniqueIndex("notifications_organization_id_unique").on(table.organizationId,table.id),uniqueIndex("notifications_dedupe_unique").on(table.organizationId,table.dedupeKey),index("notifications_recipient_unread_idx").on(table.organizationId,table.recipientUserId,table.createdAt).where(sql`${table.readAt} is null`),foreignKey({columns:[table.organizationId,table.locationId],foreignColumns:[locations.organizationId,locations.id],name:"notifications_same_location_fk"}),check("notifications_id_format",sql`${table.id} ~ '^ntf_[a-z0-9_-]{6,64}$'`),check("notifications_kind",sql`${table.kind} in ('task-assigned','deal-approval','team-message')`),check("notifications_content_length",sql`length(trim(${table.title})) between 1 and 200 and length(trim(${table.body})) between 1 and 500`),check("notifications_href_internal",sql`${table.href} like '/organizations/%'`)]);

export const teamConversations=pgTable("team_conversations",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull().references(()=>organizations.id,{onDelete:"cascade"}),locationId:text("location_id"),kind:text("kind").notNull(),name:text("name"),createdBy:text("created_by").notNull().references(()=>users.id,{onDelete:"restrict"}),participantUserIds:text("participant_user_ids").array().notNull(),idempotencyKey:text("idempotency_key").notNull(),archivedAt:timestamp("archived_at",{withTimezone:true}),...timestamps,
},table=>[uniqueIndex("team_conversations_org_id_unique").on(table.organizationId,table.id),uniqueIndex("team_conversations_idempotency_unique").on(table.organizationId,table.idempotencyKey),index("team_conversations_location_updated_idx").on(table.organizationId,table.locationId,table.updatedAt),foreignKey({columns:[table.organizationId,table.locationId],foreignColumns:[locations.organizationId,locations.id],name:"team_conversations_same_location_fk"}),check("team_conversations_id_format",sql`${table.id} ~ '^cnv_[a-z0-9_-]{6,64}$'`),check("team_conversations_kind",sql`${table.kind} in ('direct','group','department','record')`)]);
export const teamConversationParticipants=pgTable("team_conversation_participants",{
  organizationId:text("organization_id").notNull(),conversationId:text("conversation_id").notNull(),userId:text("user_id").notNull().references(()=>users.id,{onDelete:"cascade"}),role:text("role").default("member").notNull(),joinedAt:timestamp("joined_at",{withTimezone:true}).defaultNow().notNull(),lastReadAt:timestamp("last_read_at",{withTimezone:true}),
},table=>[primaryKey({columns:[table.conversationId,table.userId]}),index("team_participants_user_idx").on(table.organizationId,table.userId,table.conversationId),foreignKey({columns:[table.organizationId,table.conversationId],foreignColumns:[teamConversations.organizationId,teamConversations.id],name:"team_participants_same_conversation_fk"})]);
export const teamConversationParticipantEvents=pgTable("team_conversation_participant_events",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),conversationId:text("conversation_id").notNull(),actorUserId:text("actor_user_id").notNull().references(()=>users.id,{onDelete:"restrict"}),addedUserId:text("added_user_id").notNull().references(()=>users.id,{onDelete:"restrict"}),oldParticipantUserIds:text("old_participant_user_ids").array().notNull(),newParticipantUserIds:text("new_participant_user_ids").array().notNull(),idempotencyKey:text("idempotency_key").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),
},table=>[uniqueIndex("team_participant_events_org_id_unique").on(table.organizationId,table.id),uniqueIndex("team_participant_events_idempotency_unique").on(table.organizationId,table.conversationId,table.idempotencyKey),index("team_participant_events_conversation_time_idx").on(table.organizationId,table.conversationId,table.createdAt),foreignKey({columns:[table.organizationId,table.conversationId],foreignColumns:[teamConversations.organizationId,teamConversations.id],name:"team_participant_events_same_conversation_fk"}),check("team_participant_events_id_format",sql`${table.id} ~ '^tpe_[a-z0-9_-]{6,64}$'`)]);
export const teamMessages=pgTable("team_messages",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),conversationId:text("conversation_id").notNull(),senderUserId:text("sender_user_id").notNull().references(()=>users.id,{onDelete:"restrict"}),body:text("body").notNull(),kind:text("kind").default("text").notNull(),idempotencyKey:text("idempotency_key").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),
},table=>[uniqueIndex("team_messages_org_id_unique").on(table.organizationId,table.id),uniqueIndex("team_messages_idempotency_unique").on(table.organizationId,table.conversationId,table.idempotencyKey),index("team_messages_conversation_time_idx").on(table.organizationId,table.conversationId,table.createdAt,table.id),foreignKey({columns:[table.organizationId,table.conversationId],foreignColumns:[teamConversations.organizationId,teamConversations.id],name:"team_messages_same_conversation_fk"})]);
export const teamMessageReferences=pgTable("team_message_references",{
  id:text("id").primaryKey(),organizationId:text("organization_id").notNull(),messageId:text("message_id").notNull(),entityType:text("entity_type").notNull(),entityId:text("entity_id").notNull(),label:text("label").notNull(),href:text("href").notNull(),createdAt:timestamp("created_at",{withTimezone:true}).defaultNow().notNull(),
},table=>[uniqueIndex("team_message_references_message_unique").on(table.organizationId,table.messageId,table.entityType,table.entityId),foreignKey({columns:[table.organizationId,table.messageId],foreignColumns:[teamMessages.organizationId,teamMessages.id],name:"team_message_references_same_message_fk"}),check("team_message_references_id_format",sql`${table.id} ~ '^mrf_[a-z0-9_-]{6,64}$'`)]);

export const communications = pgTable(
  "communications",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    locationId: text("location_id"),
    customerId: text("customer_id").notNull(),
    leadId: text("lead_id"),
    actorUserId: text("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    channel: communicationChannelEnum("channel").notNull(),
    direction: communicationDirectionEnum("direction").notNull(),
    status: communicationStatusEnum("status").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    summary: text("summary").notNull(),
    externalMessageId: text("external_message_id"),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by").references(() => users.id, {
      onDelete: "set null",
    }),
    updatedBy: text("updated_by").references(() => users.id, {
      onDelete: "set null",
    }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("communications_organization_idempotency_unique").on(
      table.organizationId,
      table.idempotencyKey,
    ),
    uniqueIndex("communications_provider_message_unique")
      .on(table.organizationId, table.channel, table.externalMessageId)
      .where(sql`${table.externalMessageId} is not null`),
    index("communications_customer_occurred_idx").on(
      table.organizationId,
      table.customerId,
      table.occurredAt,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "communications_same_organization_location_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.customerId],
      foreignColumns: [customers.organizationId, customers.id],
      name: "communications_same_organization_customer_fk",
    }),
    foreignKey({
      columns: [table.organizationId, table.leadId],
      foreignColumns: [leads.organizationId, leads.id],
      name: "communications_same_organization_lead_fk",
    }),
    check("communications_id_format", sql`${table.id} ~ '^com_[a-z0-9_-]{6,64}$'`),
    check("communications_summary_length", sql`char_length(${table.summary}) between 1 and 1000`),
  ],
);

export const integrationAccounts = pgTable(
  "integration_accounts",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    locationId: text("location_id"),
    provider: text("provider").notNull(),
    providerAccountId: text("provider_account_id").notNull(),
    credentialReference: text("credential_reference").notNull(),
    webhookKeyHash: text("webhook_key_hash").notNull(),
    publicBaseUrl: text("public_base_url").notNull(),
    defaultFromAddress: text("default_from_address"),
    active: boolean("active").default(true).notNull(),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("integration_accounts_provider_account_unique").on(
      table.provider,
      table.providerAccountId,
    ),
    uniqueIndex("integration_accounts_webhook_key_unique").on(
      table.webhookKeyHash,
    ),
    index("integration_accounts_organization_idx").on(table.organizationId),
    uniqueIndex("integration_accounts_organization_id_unique").on(
      table.organizationId,
      table.id,
    ),
    foreignKey({
      columns: [table.organizationId, table.locationId],
      foreignColumns: [locations.organizationId, locations.id],
      name: "integration_accounts_same_organization_location_fk",
    }),
    check("integration_accounts_id_format", sql`${table.id} ~ '^int_[a-z0-9_-]{6,64}$'`),
    check("integration_accounts_provider", sql`${table.provider} in ('twilio')`),
    check("integration_accounts_public_https", sql`${table.publicBaseUrl} ~ '^https://[^/]+(:[0-9]+)?$'`),
    check("integration_accounts_credential_reference", sql`${table.credentialReference} ~ '^[A-Z][A-Z0-9_]{2,63}$'`),
  ],
);

export const integrationEvents = pgTable(
  "integration_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull(),
    integrationId: text("integration_id").notNull(),
    provider: text("provider").notNull(),
    providerEventId: text("provider_event_id").notNull(),
    eventType: text("event_type").notNull(),
    status: integrationEventStatusEnum("status").default("pending").notNull(),
    payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
    failureCode: text("failure_code"),
    processedAt: timestamp("processed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("integration_events_provider_event_unique").on(
      table.organizationId,
      table.provider,
      table.providerEventId,
      table.eventType,
    ),
    index("integration_events_status_idx").on(
      table.organizationId,
      table.status,
      table.createdAt,
    ),
    foreignKey({
      columns: [table.organizationId, table.integrationId],
      foreignColumns: [integrationAccounts.organizationId, integrationAccounts.id],
      name: "integration_events_same_organization_integration_fk",
    }),
    check("integration_events_id_format", sql`${table.id} ~ '^evt_[a-z0-9_-]{6,64}$'`),
  ],
);

export const communicationConsentEvents = pgTable(
  "communication_consent_events",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(),
    locationId: text("location_id"), customerId: text("customer_id").notNull(),
    channel: communicationChannelEnum("channel").notNull(), purpose: consentPurposeEnum("purpose").notNull(),
    address: text("address").notNull(), action: consentActionEnum("action").notNull(),
    basis: consentBasisEnum("basis").notNull(), evidenceReference: text("evidence_reference").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("consent_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("consent_events_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("consent_events_effective_idx").on(table.organizationId, table.customerId, table.channel, table.purpose, table.address, table.occurredAt),
    foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "consent_events_same_organization_location_fk" }),
    foreignKey({ columns: [table.organizationId, table.customerId], foreignColumns: [customers.organizationId, customers.id], name: "consent_events_same_organization_customer_fk" }),
    check("consent_events_id_format", sql`${table.id} ~ '^cns_[a-z0-9_-]{6,64}$'`),
    check("consent_events_basis_action", sql`(${table.action} = 'revoked' AND ${table.basis} = 'not-applicable') OR (${table.action} = 'granted' AND ${table.basis} <> 'not-applicable')`),
  ],
);

export const communicationSendAttempts = pgTable(
  "communication_send_attempts",
  {
    id: text("id").primaryKey(), organizationId: text("organization_id").notNull(),
    locationId: text("location_id"), customerId: text("customer_id").notNull(), leadId: text("lead_id"),
    integrationId: text("integration_id").notNull(), consentEventId: text("consent_event_id").notNull(),
    channel: communicationChannelEnum("channel").notNull(), purpose: consentPurposeEnum("purpose").notNull(),
    destination: text("destination").notNull(), body: text("body").notNull(),
    status: sendAttemptStatusEnum("status").default("queued").notNull(),
    notBefore: timestamp("not_before", { withTimezone: true }).notNull(),
    providerMessageId: text("provider_message_id"), providerStatus: text("provider_status"),
    failureCode: text("failure_code"), resolutionEvidenceReference: text("resolution_evidence_reference"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: text("resolved_by").references(() => users.id, { onDelete: "set null" }),
    idempotencyKey: text("idempotency_key").notNull(),
    requestedBy: text("requested_by").references(() => users.id, { onDelete: "set null" }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("send_attempts_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("send_attempts_organization_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    uniqueIndex("send_attempts_provider_message_unique").on(table.organizationId, table.providerMessageId).where(sql`${table.providerMessageId} is not null`),
    index("send_attempts_dispatch_idx").on(table.organizationId, table.status, table.notBefore),
    foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "send_attempts_same_organization_location_fk" }),
    foreignKey({ columns: [table.organizationId, table.customerId], foreignColumns: [customers.organizationId, customers.id], name: "send_attempts_same_organization_customer_fk" }),
    foreignKey({ columns: [table.organizationId, table.leadId], foreignColumns: [leads.organizationId, leads.id], name: "send_attempts_same_organization_lead_fk" }),
    foreignKey({ columns: [table.organizationId, table.integrationId], foreignColumns: [integrationAccounts.organizationId, integrationAccounts.id], name: "send_attempts_same_organization_integration_fk" }),
    foreignKey({ columns: [table.organizationId, table.consentEventId], foreignColumns: [communicationConsentEvents.organizationId, communicationConsentEvents.id], name: "send_attempts_same_organization_consent_fk" }),
    check("send_attempts_id_format", sql`${table.id} ~ '^snd_[a-z0-9_-]{6,64}$'`),
    check("send_attempts_body_length", sql`char_length(${table.body}) between 1 and 1600`),
    check("send_attempts_resolution_consistent", sql`(${table.resolutionEvidenceReference} is null) = (${table.resolvedAt} is null)`),
  ],
);

export const externalRecordMappings = pgTable(
  "external_record_mappings",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "cascade" }),
    provider: text("provider").notNull(),
    sourceBaseId: text("source_base_id"),
    sourceTableId: text("source_table_id"),
    sourceRecordId: text("source_record_id").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    sourceModifiedAt: timestamp("source_modified_at", { withTimezone: true }),
    lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
    ...timestamps,
  },
  (table) => [
    uniqueIndex("external_record_mappings_source_unique").on(
      table.provider,
      table.sourceBaseId,
      table.sourceTableId,
      table.sourceRecordId,
    ),
    uniqueIndex("external_record_mappings_entity_unique").on(
      table.organizationId,
      table.provider,
      table.entityType,
      table.entityId,
    ),
    index("external_record_mappings_organization_idx").on(table.organizationId),
  ],
);

export const auditLogs = pgTable(
  "audit_logs",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id")
      .notNull()
      .references(() => organizations.id, { onDelete: "restrict" }),
    actorId: text("actor_id"),
    action: text("action").notNull(),
    entityType: text("entity_type").notNull(),
    entityId: text("entity_id").notNull(),
    source: text("source").notNull(),
    correlationId: text("correlation_id").notNull(),
    oldValues: jsonb("old_values").$type<Record<string, unknown>>(),
    newValues: jsonb("new_values").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .defaultNow()
      .notNull(),
  },
  (table) => [
    index("audit_logs_organization_created_idx").on(
      table.organizationId,
      table.createdAt,
    ),
    index("audit_logs_entity_idx").on(table.entityType, table.entityId),
    index("audit_logs_correlation_idx").on(table.correlationId),
    check("audit_logs_id_format", sql`${table.id} ~ '^aud_[a-z0-9_-]{6,64}$'`),
  ],
);

export const productUsageEvents = pgTable(
  "product_usage_events",
  {
    id: text("id").primaryKey(),
    organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    locationId: text("location_id"),
    eventName: text("event_name").notNull(),
    actorType: text("actor_type").notNull(),
    dataClass: text("data_class").notNull(),
    workspace: text("workspace").notNull(),
    feature: text("feature").notNull(),
    action: text("action").notNull(),
    roleKey: text("role_key"),
    release: text("release").notNull(),
    deviceClass: text("device_class").notNull(),
    requestId: text("request_id"),
    featureFlags: jsonb("feature_flags").$type<Record<string, boolean>>().default({}).notNull(),
    attributes: jsonb("attributes").$type<Record<string, string | number | boolean | null>>().default({}).notNull(),
    idempotencyKey: text("idempotency_key").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("product_usage_events_organization_id_unique").on(table.organizationId, table.id),
    uniqueIndex("product_usage_events_idempotency_unique").on(table.organizationId, table.idempotencyKey),
    index("product_usage_events_tenant_time_idx").on(table.organizationId, table.occurredAt),
    index("product_usage_events_release_idx").on(table.organizationId, table.release, table.occurredAt),
    foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "product_usage_events_same_location_fk" }),
    check("product_usage_events_id_format", sql`${table.id} ~ '^pue_[a-z0-9_-]{6,64}$'`),
    check("product_usage_events_name", sql`${table.eventName} ~ '^[a-z][a-z0-9-]{1,39}\.[a-z][a-z0-9-]{1,39}$'`),
    check("product_usage_events_actor_type", sql`${table.actorType} in ('dealer-user','dealerflow-staff','automation','synthetic')`),
    check("product_usage_events_data_class", sql`${table.dataClass} in ('demo','pilot','production')`),
    check("product_usage_events_device_class", sql`${table.deviceClass} in ('desktop','tablet','mobile','server')`),
  ],
);

export const importBatches = pgTable("import_batches", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull().references(() => organizations.id, { onDelete: "restrict" }),
  domain: text("domain").notNull(), sourceName: text("source_name").notNull(), sourceChecksum: text("source_checksum").notNull(),
  mapping: jsonb("mapping").$type<Record<string, string>>().notNull(), status: text("status").notNull(),
  totalRows: integer("total_rows").notNull(), validRows: integer("valid_rows").notNull(), rejectedRows: integer("rejected_rows").notNull(),
  duplicateRows: integer("duplicate_rows").notNull(), unresolvedRows: integer("unresolved_rows").notNull(),
  idempotencyKey: text("idempotency_key").notNull(), createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), completedAt: timestamp("completed_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("import_batches_organization_id_unique").on(table.organizationId, table.id),
  uniqueIndex("import_batches_idempotency_unique").on(table.organizationId, table.idempotencyKey),
  index("import_batches_status_idx").on(table.organizationId, table.status, table.createdAt),
  check("import_batches_id_format", sql`${table.id} ~ '^imb_[a-z0-9_-]{6,64}$'`),
  check("import_batches_domain", sql`${table.domain} in ('customer-lead','inventory','user')`),
  check("import_batches_status", sql`${table.status} in ('review-required','ready','completed','failed','aborted','reversed')`),
  check("import_batches_checksum", sql`${table.sourceChecksum} ~ '^[a-f0-9]{64}$'`),
  check("import_batches_source_name_length", sql`char_length(trim(${table.sourceName})) between 1 and 255`),
  check("import_batches_idempotency_length", sql`char_length(trim(${table.idempotencyKey})) between 1 and 200`),
  check("import_batches_counts", sql`${table.totalRows} between 1 and 10000 and ${table.validRows} >= 0 and ${table.rejectedRows} >= 0 and ${table.duplicateRows} >= 0 and ${table.unresolvedRows} >= 0 and ${table.validRows}+${table.rejectedRows}+${table.duplicateRows}+${table.unresolvedRows}=${table.totalRows}`),
]);

export const importBatchRows = pgTable("import_batch_rows", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), batchId: text("batch_id").notNull(),
  rowNumber: integer("row_number").notNull(), status: text("status").notNull(),
  canonical: jsonb("canonical").$type<Record<string, string | number | boolean>>().notNull(),
  issues: jsonb("issues").$type<readonly Record<string, unknown>[]>().default([]).notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("import_batch_rows_organization_id_unique").on(table.organizationId, table.id),
  uniqueIndex("import_batch_rows_number_unique").on(table.organizationId, table.batchId, table.rowNumber),
  foreignKey({ columns: [table.organizationId, table.batchId], foreignColumns: [importBatches.organizationId, importBatches.id], name: "import_batch_rows_same_batch_fk" }),
  check("import_batch_rows_id_format", sql`${table.id} ~ '^imr_[a-z0-9_-]{6,64}$'`),
  check("import_batch_rows_number", sql`${table.rowNumber} between 1 and 10000`),
  check("import_batch_rows_status", sql`${table.status} in ('valid','rejected','duplicate','needs-review')`),
]);

export const importAppliedRecords = pgTable("import_applied_records", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), batchId: text("batch_id").notNull(),
  rowNumber: integer("row_number").notNull(), entityKind: text("entity_kind").notNull(), entityId: text("entity_id").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(), reversedAt: timestamp("reversed_at", { withTimezone: true }),
  reversedBy: text("reversed_by").references(() => users.id, { onDelete: "restrict" }),
}, (table) => [
  uniqueIndex("import_applied_records_organization_id_unique").on(table.organizationId, table.id),
  uniqueIndex("import_applied_records_entity_unique").on(table.organizationId, table.batchId, table.entityKind, table.entityId),
  index("import_applied_records_batch_row_idx").on(table.organizationId, table.batchId, table.rowNumber),
  foreignKey({ columns: [table.organizationId, table.batchId], foreignColumns: [importBatches.organizationId, importBatches.id], name: "import_applied_records_same_batch_fk" }),
  check("import_applied_records_id_format", sql`${table.id} ~ '^iar_[a-z0-9_-]{6,64}$'`),
  check("import_applied_records_row_number", sql`${table.rowNumber} between 1 and 10000`),
  check("import_applied_records_entity_kind", sql`${table.entityKind} in ('customer','lead','vehicle','inventory-unit')`),
  check("import_applied_records_reversal", sql`(${table.reversedAt} is null)=(${table.reversedBy} is null)`),
]);

export const dealQuoteApprovals = pgTable("deal_quote_approvals", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  quoteId: text("quote_id").notNull(),
  status: quoteApprovalStatusEnum("status").default("pending").notNull(),
  requestReason: text("request_reason"),
  decisionReason: text("decision_reason"),
  requestedBy: text("requested_by").references(() => users.id, { onDelete: "set null" }),
  requestedAt: timestamp("requested_at", { withTimezone: true }).defaultNow().notNull(),
  decidedBy: text("decided_by").references(() => users.id, { onDelete: "set null" }),
  decidedAt: timestamp("decided_at", { withTimezone: true }),
  requestIdempotencyKey: text("request_idempotency_key").notNull(),
  decisionIdempotencyKey: text("decision_idempotency_key"),
  ...timestamps,
}, (table) => [
  uniqueIndex("quote_approvals_organization_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_approvals_one_per_quote_unique").on(table.organizationId, table.quoteId),
  uniqueIndex("quote_approvals_request_idempotency_unique").on(table.organizationId, table.requestIdempotencyKey),
  index("quote_approvals_status_time_idx").on(table.organizationId, table.status, table.requestedAt),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_approvals_same_organization_quote_fk" }),
]);

export const quoteApprovalPolicies = pgTable("quote_approval_policies", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id"),
  enabled: boolean("enabled").default(true).notNull(),
  alwaysRequireApproval: boolean("always_require_approval").default(false).notNull(),
  discountThresholdCents: integer("discount_threshold_cents"),
  version: integer("version").default(1).notNull(),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
}, (table) => [
  uniqueIndex("quote_approval_policies_organization_id_unique").on(table.organizationId, table.id),
  index("quote_approval_policies_lookup_idx").on(table.organizationId, table.locationId, table.enabled),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "quote_approval_policies_same_organization_location_fk" }),
]);

export const quoteCommercialTerms = pgTable("quote_commercial_terms", {
  quoteId: text("quote_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  tradeAppraisalId: text("trade_appraisal_id"),
  tradeAllowanceCents: integer("trade_allowance_cents").default(0).notNull(),
  tradePayoffCents: integer("trade_payoff_cents").default(0).notNull(),
  tradeEquityCents: integer("trade_equity_cents").default(0).notNull(),
  cashDownCents: integer("cash_down_cents").default(0).notNull(),
  amountFinancedCents: integer("amount_financed_cents"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_commercial_terms_org_quote_unique").on(table.organizationId, table.quoteId),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_commercial_terms_same_organization_quote_fk" }),
  foreignKey({ columns: [table.organizationId, table.tradeAppraisalId], foreignColumns: [tradeAppraisals.organizationId, tradeAppraisals.id], name: "quote_commercial_terms_same_organization_trade_fk" }),
]);

export const quoteFinanceTerms = pgTable("quote_finance_terms", {
  quoteId: text("quote_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  aprBasisPoints: integer("apr_basis_points").notNull(),
  termMonths: integer("term_months").notNull(),
  estimatedPaymentCents: integer("estimated_payment_cents").notNull(),
  sourceType: financeTermSourceTypeEnum("source_type").notNull(),
  sourceLabel: text("source_label").notNull(),
  sourceReference: text("source_reference"),
  capturedBy: text("captured_by").references(() => users.id, { onDelete: "set null" }),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_finance_terms_org_quote_unique").on(table.organizationId, table.quoteId),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_finance_terms_same_organization_quote_fk" }),
]);

export const quoteLeaseTerms = pgTable("quote_lease_terms", {
  quoteId: text("quote_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  adjustedCapCostCents: integer("adjusted_cap_cost_cents").notNull(),
  residualValueCents: integer("residual_value_cents").notNull(),
  moneyFactorPpm: integer("money_factor_ppm").notNull(),
  termMonths: integer("term_months").notNull(),
  annualMileage: integer("annual_mileage"),
  acquisitionFeeCents: integer("acquisition_fee_cents").default(0).notNull(),
  capCostReductionCents: integer("cap_cost_reduction_cents").default(0).notNull(),
  rebateCents: integer("rebate_cents").default(0).notNull(),
  basePaymentCents: integer("base_payment_cents").notNull(),
  sourceType: leaseTermSourceTypeEnum("source_type").notNull(),
  sourceLabel: text("source_label").notNull(),
  sourceReference: text("source_reference"),
  capturedBy: text("captured_by").references(() => users.id, { onDelete: "set null" }),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_lease_terms_org_quote_unique").on(table.organizationId, table.quoteId),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_lease_terms_same_organization_quote_fk" }),
]);

export const quoteProductScenarios = pgTable("quote_product_scenarios", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), quoteId: text("quote_id").notNull(),
  stableKey: text("stable_key").notNull(), position: integer("position").notNull(), productKind: text("product_kind").notNull(),
  inventoryUnitId: text("inventory_unit_id"), productReference: text("product_reference").notNull(), label: text("label").notNull(),
  transactionMetadata: jsonb("transaction_metadata").$type<Record<string, unknown>>().default({}).notNull(),
  sourceType: text("source_type").notNull(), sourceReference: text("source_reference"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_product_scenarios_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_product_scenarios_quote_stable_unique").on(table.organizationId, table.quoteId, table.stableKey),
  uniqueIndex("quote_product_scenarios_quote_position_unique").on(table.organizationId, table.quoteId, table.position),
  uniqueIndex("quote_product_scenarios_quote_id_unique").on(table.organizationId, table.quoteId, table.id),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_product_scenarios_quote_fk" }),
  foreignKey({ columns: [table.organizationId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.id], name: "quote_product_scenarios_inventory_fk" }),
  check("quote_product_scenarios_id_format", sql`${table.id} ~ '^qps_[a-z0-9_-]{6,64}$'`),
  check("quote_product_scenarios_position", sql`${table.position} >= 0`),
  check("quote_product_scenarios_product_kind", sql`${table.productKind} in ('vehicle','generic')`),
]);

export const quotePaymentScenarios = pgTable("quote_payment_scenarios", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), quoteId: text("quote_id").notNull(), productScenarioId: text("product_scenario_id").notNull(),
  stableKey: text("stable_key").notNull(), position: integer("position").notNull(), mode: text("mode").notNull(), calculationStatus: text("calculation_status").notNull(),
  termMonths: integer("term_months"), aprBasisPoints: integer("apr_basis_points"), cashDownCents: integer("cash_down_cents").default(0).notNull(),
  amountFinancedCents: integer("amount_financed_cents"), paymentCents: integer("payment_cents"), totalPaymentCents: integer("total_payment_cents"), financeChargeCents: integer("finance_charge_cents"),
  modeMetadata: jsonb("mode_metadata").$type<Record<string, unknown>>().default({}).notNull(), sourceType: text("source_type").notNull(),
  sourceLabel: text("source_label").notNull(), sourceReference: text("source_reference"), calculationPolicyVersion: text("calculation_policy_version").notNull(),
  roundingPolicyVersion: text("rounding_policy_version").notNull(), calculationFingerprint: text("calculation_fingerprint").notNull(),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_payment_scenarios_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_payment_scenarios_product_stable_unique").on(table.organizationId, table.productScenarioId, table.stableKey),
  uniqueIndex("quote_payment_scenarios_product_position_unique").on(table.organizationId, table.productScenarioId, table.position),
  uniqueIndex("quote_payment_scenarios_fingerprint_idx").on(table.organizationId, table.quoteId, table.calculationFingerprint),
  foreignKey({ columns: [table.organizationId, table.quoteId, table.productScenarioId], foreignColumns: [quoteProductScenarios.organizationId, quoteProductScenarios.quoteId, quoteProductScenarios.id], name: "quote_payment_scenarios_product_fk" }),
  check("quote_payment_scenarios_id_format", sql`${table.id} ~ '^qpy_[a-z0-9_-]{6,64}$'`),
  check("quote_payment_scenarios_mode", sql`${table.mode} in ('cash','finance','lease')`),
  check("quote_payment_scenarios_status", sql`${table.calculationStatus} in ('complete','incomplete')`),
  check("quote_payment_scenarios_fingerprint", sql`${table.calculationFingerprint} ~ '^[a-f0-9]{64}$'`),
]);

export const quoteTradeSnapshots = pgTable("quote_trade_snapshots", {
  id: text("id").primaryKey(), organizationId: text("organization_id").notNull(), quoteId: text("quote_id").notNull(), productScenarioId: text("product_scenario_id").notNull(),
  tradeAppraisalId: text("trade_appraisal_id").notNull(), position: integer("position").notNull(), appraisalVersion: integer("appraisal_version").notNull(),
  appraisalRevisionAt: timestamp("appraisal_revision_at", { withTimezone: true }).notNull(), appraisalAllowanceCents: integer("appraisal_allowance_cents").notNull(),
  quoteAllowanceCents: integer("quote_allowance_cents").notNull(), payoffCents: integer("payoff_cents").notNull(), equityCents: integer("equity_cents").notNull(),
  quoteAdjustmentCents: integer("quote_adjustment_cents").default(0).notNull(), adjustmentReason: text("adjustment_reason"),
  taxTreatmentMetadata: jsonb("tax_treatment_metadata").$type<Record<string, unknown>>().default({}).notNull(), sourceType: text("source_type").notNull(), sourceReference: text("source_reference"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }), createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_trade_snapshots_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_trade_snapshots_product_position_unique").on(table.organizationId, table.productScenarioId, table.position),
  uniqueIndex("quote_trade_snapshots_product_appraisal_unique").on(table.organizationId, table.productScenarioId, table.tradeAppraisalId),
  foreignKey({ columns: [table.organizationId, table.quoteId, table.productScenarioId], foreignColumns: [quoteProductScenarios.organizationId, quoteProductScenarios.quoteId, quoteProductScenarios.id], name: "quote_trade_snapshots_product_fk" }),
  foreignKey({ columns: [table.organizationId, table.tradeAppraisalId], foreignColumns: [tradeAppraisals.organizationId, tradeAppraisals.id], name: "quote_trade_snapshots_appraisal_fk" }),
  check("quote_trade_snapshots_id_format", sql`${table.id} ~ '^qts_[a-z0-9_-]{6,64}$'`),
  check("quote_trade_snapshots_equity", sql`${table.equityCents} = ${table.quoteAllowanceCents} - ${table.payoffCents}`),
  check("quote_trade_snapshots_adjustment", sql`${table.quoteAdjustmentCents} = ${table.quoteAllowanceCents} - ${table.appraisalAllowanceCents}`),
]);

export const incentivePrograms = pgTable("incentive_programs", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id"),
  code: text("code").notNull(),
  name: text("name").notNull(),
  sourceType: incentiveSourceTypeEnum("source_type").notNull(),
  sourceLabel: text("source_label").notNull(),
  sourceReference: text("source_reference"),
  startsAt: timestamp("starts_at", { withTimezone: true }),
  endsAt: timestamp("ends_at", { withTimezone: true }),
  active: boolean("active").default(true).notNull(),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
}, (table) => [
  uniqueIndex("incentive_programs_org_id_unique").on(table.organizationId, table.id),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "incentive_programs_same_organization_location_fk" }),
]);

export const quoteIncentiveApplications = pgTable("quote_incentive_applications", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  quoteId: text("quote_id").notNull(),
  quoteLineId: text("quote_line_id").notNull(),
  programId: text("program_id").notNull(),
  amountCents: integer("amount_cents").notNull(),
  eligibilityStatus: incentiveEligibilityStatusEnum("eligibility_status").default("pending").notNull(),
  eligibilityBasis: text("eligibility_basis"),
  verifiedBy: text("verified_by").references(() => users.id, { onDelete: "set null" }),
  verifiedAt: timestamp("verified_at", { withTimezone: true }),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_incentives_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_incentives_line_program_unique").on(table.organizationId, table.quoteLineId, table.programId),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_incentives_same_organization_quote_fk" }),
  foreignKey({ columns: [table.organizationId, table.quoteId, table.quoteLineId], foreignColumns: [dealQuoteLines.organizationId, dealQuoteLines.quoteId, dealQuoteLines.id], name: "quote_incentives_same_organization_line_fk" }),
  foreignKey({ columns: [table.organizationId, table.programId], foreignColumns: [incentivePrograms.organizationId, incentivePrograms.id], name: "quote_incentives_same_organization_program_fk" }),
]);

export const backendProductCatalog = pgTable("backend_product_catalog", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id"),
  code: text("code").notNull(),
  name: text("name").notNull(),
  productType: backendProductTypeEnum("product_type").notNull(),
  quoteLineCategory: quoteLineCategoryEnum("quote_line_category").notNull(),
  providerName: text("provider_name"),
  active: boolean("active").default(true).notNull(),
  defaultCostCents: integer("default_cost_cents"),
  createdBy: text("created_by").references(() => users.id, { onDelete: "set null" }),
  updatedBy: text("updated_by").references(() => users.id, { onDelete: "set null" }),
  ...timestamps,
}, (table) => [
  uniqueIndex("backend_product_catalog_org_id_unique").on(table.organizationId, table.id),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "backend_product_catalog_same_organization_location_fk" }),
]);

export const quoteBackendProductSnapshots = pgTable("quote_backend_product_snapshots", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  quoteId: text("quote_id").notNull(),
  quoteLineId: text("quote_line_id").notNull(),
  productId: text("product_id").notNull(),
  sellCents: integer("sell_cents").notNull(),
  costCents: integer("cost_cents").notNull(),
  grossCents: integer("gross_cents").notNull(),
  capturedBy: text("captured_by").references(() => users.id, { onDelete: "set null" }),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("quote_backend_snapshots_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_backend_snapshots_line_unique").on(table.organizationId, table.quoteLineId),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_backend_snapshots_same_organization_quote_fk" }),
  foreignKey({ columns: [table.organizationId, table.quoteId, table.quoteLineId], foreignColumns: [dealQuoteLines.organizationId, dealQuoteLines.quoteId, dealQuoteLines.id], name: "quote_backend_snapshots_same_organization_line_fk" }),
  foreignKey({ columns: [table.organizationId, table.productId], foreignColumns: [backendProductCatalog.organizationId, backendProductCatalog.id], name: "quote_backend_snapshots_same_organization_product_fk" }),
]);

export const inventoryCostSnapshots = pgTable("inventory_cost_snapshots", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id").notNull(),
  inventoryUnitId: text("inventory_unit_id").notNull(),
  costCents: integer("cost_cents").notNull(),
  sourceType: text("source_type").notNull(),
  sourceLabel: text("source_label").notNull(),
  sourceReference: text("source_reference"),
  version: integer("version").default(1).notNull(),
  previousSnapshotId: text("previous_snapshot_id"),
  effectiveAt: timestamp("effective_at", { withTimezone: true }).notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
  capturedBy: text("captured_by").notNull().references(() => users.id, { onDelete: "restrict" }),
}, (table) => [
  uniqueIndex("inventory_cost_snapshots_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("inventory_cost_snapshots_unit_version_unique").on(table.organizationId, table.inventoryUnitId, table.version),
  index("inventory_cost_snapshots_unit_effective_idx").on(table.organizationId, table.inventoryUnitId, table.effectiveAt),
  foreignKey({ columns: [table.organizationId, table.locationId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.locationId, inventoryUnits.id], name: "inventory_cost_snapshots_inventory_fk" }),
]);

export const quotePackPolicies = pgTable("quote_pack_policies", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id"),
  enabled: boolean("enabled").default(false).notNull(),
  packAmountCents: integer("pack_amount_cents"),
  version: integer("version").default(1).notNull(),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  updatedBy: text("updated_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  ...timestamps,
}, (table) => [
  uniqueIndex("quote_pack_policies_org_id_unique").on(table.organizationId, table.id),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "quote_pack_policies_location_fk" }),
]);

export const quoteProfitabilitySnapshots = pgTable("quote_profitability_snapshots", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id").notNull(),
  quoteId: text("quote_id").notNull(),
  inventoryUnitId: text("inventory_unit_id").notNull(),
  inventoryCostSnapshotId: text("inventory_cost_snapshot_id").notNull(),
  packPolicyId: text("pack_policy_id"),
  vehicleSellCents: integer("vehicle_sell_cents").notNull(),
  vehicleCostCents: integer("vehicle_cost_cents").notNull(),
  packCents: integer("pack_cents").default(0).notNull(),
  frontGrossCents: integer("front_gross_cents").notNull(),
  backendGrossCents: integer("backend_gross_cents").notNull(),
  totalGrossCents: integer("total_gross_cents").notNull(),
  capturedAt: timestamp("captured_at", { withTimezone: true }).defaultNow().notNull(),
  capturedBy: text("captured_by").notNull().references(() => users.id, { onDelete: "restrict" }),
}, (table) => [
  uniqueIndex("quote_profitability_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("quote_profitability_quote_unique").on(table.organizationId, table.quoteId),
  foreignKey({ columns: [table.organizationId, table.quoteId], foreignColumns: [dealQuotes.organizationId, dealQuotes.id], name: "quote_profitability_quote_fk" }),
  foreignKey({ columns: [table.organizationId, table.locationId, table.inventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.locationId, inventoryUnits.id], name: "quote_profitability_inventory_fk" }),
  foreignKey({ columns: [table.organizationId, table.inventoryCostSnapshotId], foreignColumns: [inventoryCostSnapshots.organizationId, inventoryCostSnapshots.id], name: "quote_profitability_cost_fk" }),
  foreignKey({ columns: [table.organizationId, table.packPolicyId], foreignColumns: [quotePackPolicies.organizationId, quotePackPolicies.id], name: "quote_profitability_pack_fk" }),
]);

export const leadIntakeRecords = pgTable("lead_intake_records", {
  id: text("id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id").notNull(),
  customerId: text("customer_id").notNull(),
  leadId: text("lead_id").notNull(),
  source: text("source").notNull(),
  sourceLeadId: text("source_lead_id"),
  receivedAt: timestamp("received_at", { withTimezone: true }).notNull(),
  preferredContactMethod: text("preferred_contact_method"),
  message: text("message"),
  rawPayload: jsonb("raw_payload").$type<Record<string, unknown>>(),
  vehicleInterest: jsonb("vehicle_interest").$type<Record<string, unknown>>(),
  resolvedVehicleId: text("resolved_vehicle_id"),
  resolvedInventoryUnitId: text("resolved_inventory_unit_id"),
  vehicleMatchMethod: text("vehicle_match_method"),
  assignedUserId: text("assigned_user_id"),
  followUpTaskId: text("follow_up_task_id").notNull(),
  appointmentId: text("appointment_id"),
  communicationStatus: text("communication_status").default("not-sent").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  createdBy: text("created_by").notNull().references(() => users.id, { onDelete: "restrict" }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("lead_intakes_org_id_unique").on(table.organizationId, table.id),
  uniqueIndex("lead_intakes_idempotency_unique").on(table.organizationId, table.idempotencyKey),
  uniqueIndex("lead_intakes_source_lead_unique")
    .on(table.organizationId, sql`lower(${table.source})`, table.sourceLeadId)
    .where(sql`${table.sourceLeadId} is not null`),
  index("lead_intakes_received_idx").on(table.organizationId, table.locationId, table.receivedAt),
  index("lead_intakes_lead_idx").on(table.organizationId, table.leadId),
  foreignKey({ columns: [table.organizationId, table.customerId, table.leadId], foreignColumns: [leads.organizationId, leads.customerId, leads.id], name: "lead_intakes_same_lead_fk" }),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "lead_intakes_location_fk" }),
  foreignKey({ columns: [table.organizationId, table.resolvedVehicleId], foreignColumns: [vehicles.organizationId, vehicles.id], name: "lead_intakes_vehicle_fk" }),
  foreignKey({ columns: [table.organizationId, table.locationId, table.resolvedInventoryUnitId], foreignColumns: [inventoryUnits.organizationId, inventoryUnits.locationId, inventoryUnits.id], name: "lead_intakes_inventory_fk" }),
  foreignKey({ columns: [table.organizationId, table.followUpTaskId], foreignColumns: [tasks.organizationId, tasks.id], name: "lead_intakes_task_fk" }),
  foreignKey({ columns: [table.organizationId, table.appointmentId], foreignColumns: [appointments.organizationId, appointments.id], name: "lead_intakes_appointment_fk" }),
]);

// B1-A.3 transaction foundation candidates. These definitions mirror the
// unpublished 0072-0074 SQL without changing migration history.
export const transactionReceipts = pgTable("transaction_receipts", {
  receiptId: text("receipt_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  locationId: text("location_id"),
  operationId: text("operation_id").notNull(),
  operationType: text("operation_type").notNull(),
  schemaVersion: integer("schema_version").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  requestFingerprint: text("request_fingerprint").notNull(),
  actorUserId: text("actor_user_id").notNull(),
  authorizationProvenance: jsonb("authorization_provenance").$type<Record<string, unknown>>().notNull(),
  entityType: text("entity_type"),
  entityId: text("entity_id"),
  outcome: text("outcome").notNull(),
  committedEvidence: jsonb("committed_evidence").$type<Record<string, unknown>>(),
  reconciliationStatus: text("reconciliation_status").default("not_required").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  reconciledAt: timestamp("reconciled_at", { withTimezone: true }),
}, (table) => [
  uniqueIndex("transaction_receipts_org_id_unique").on(table.organizationId, table.receiptId),
  uniqueIndex("transaction_receipts_operation_unique").on(table.organizationId, table.operationId),
  uniqueIndex("transaction_receipts_idempotency_unique").on(table.organizationId, table.idempotencyKey, table.schemaVersion),
  index("transaction_receipts_entity_idx").on(table.organizationId, table.entityType, table.entityId),
  index("transaction_receipts_reconcile_idx").on(table.organizationId, table.reconciliationStatus, table.createdAt),
  check("transaction_receipts_schema_version_check", sql`${table.schemaVersion} > 0`),
  check("transaction_receipts_outcome_check", sql`${table.outcome} in ('committed','rejected','unknown','reconciled')`),
  check("transaction_receipts_reconciliation_status_check", sql`${table.reconciliationStatus} in ('not_required','pending','resolved','conflict')`),
  foreignKey({ columns: [table.organizationId, table.locationId], foreignColumns: [locations.organizationId, locations.id], name: "transaction_receipts_location_fk" }),
  foreignKey({ columns: [table.organizationId, table.actorUserId], foreignColumns: [organizationMemberships.organizationId, organizationMemberships.userId], name: "transaction_receipts_actor_fk" }),
  pgPolicy("transaction_receipts_current_tenant_select", {
    for: "select",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
  pgPolicy("transaction_receipts_current_tenant_insert", {
    for: "insert",
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
  pgPolicy("transaction_receipts_authorized_reconcile", {
    for: "update",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'') AND "outcome"='unknown' AND "reconciliation_status"='pending' AND "actor_user_id"=nullif(current_setting('app.user_id',true),'')`,
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'') AND "outcome"='reconciled' AND "reconciliation_status"='resolved'`,
  }),
]).enableRLS();

export const transactionOutbox = pgTable("transaction_outbox", {
  eventId: text("event_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  receiptId: text("receipt_id").notNull(),
  aggregateType: text("aggregate_type").notNull(),
  aggregateId: text("aggregate_id").notNull(),
  eventType: text("event_type").notNull(),
  schemaVersion: integer("schema_version").notNull(),
  idempotencyKey: text("idempotency_key").notNull(),
  payload: jsonb("payload").$type<Record<string, unknown>>().notNull(),
  state: text("state").default("pending").notNull(),
  attemptCount: integer("attempt_count").default(0).notNull(),
  nextAttemptAt: timestamp("next_attempt_at", { withTimezone: true }).defaultNow().notNull(),
  leaseOwner: text("lease_owner"),
  // Keep the PostgreSQL bigint default numeric for Drizzle snapshot stability;
  // selected values remain JavaScript bigint and never lose fencing precision.
  leaseToken: bigint("lease_token", { mode: "bigint" }).default(0 as unknown as bigint).notNull(),
  leaseUntil: timestamp("lease_until", { withTimezone: true }),
  lastErrorCode: text("last_error_code"),
  lastErrorContext: jsonb("last_error_context").$type<Record<string, unknown>>(),
  deliveredAt: timestamp("delivered_at", { withTimezone: true }),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  uniqueIndex("transaction_outbox_org_event_unique").on(table.organizationId, table.eventId),
  uniqueIndex("transaction_outbox_idempotency_unique").on(table.organizationId, table.idempotencyKey),
  index("transaction_outbox_due_idx").on(table.state, table.nextAttemptAt, table.createdAt),
  index("transaction_outbox_aggregate_idx").on(table.organizationId, table.aggregateType, table.aggregateId),
  check("transaction_outbox_schema_version_check", sql`${table.schemaVersion} > 0`),
  check("transaction_outbox_attempt_count_check", sql`${table.attemptCount} >= 0`),
  check("transaction_outbox_state_check", sql`${table.state} in ('pending','leased','delivered','retryable','dead_letter','unknown')`),
  foreignKey({ columns: [table.organizationId, table.receiptId], foreignColumns: [transactionReceipts.organizationId, transactionReceipts.receiptId], name: "transaction_outbox_receipt_fk" }),
  pgPolicy("transaction_outbox_current_tenant_select", {
    for: "select",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
  pgPolicy("transaction_outbox_current_tenant_insert", {
    for: "insert",
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
  pgPolicy("transaction_outbox_current_tenant_update", {
    for: "update",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
]).enableRLS();

export const transactionOutboxDeliveryAttempts = pgTable("transaction_outbox_delivery_attempts", {
  attemptId: text("attempt_id").primaryKey(),
  organizationId: text("organization_id").notNull(),
  eventId: text("event_id").notNull(),
  leaseOwner: text("lease_owner").notNull(),
  leaseToken: bigint("lease_token", { mode: "bigint" }).notNull(),
  outcome: text("outcome").notNull(),
  errorCode: text("error_code"),
  evidence: jsonb("evidence").$type<Record<string, unknown>>(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
}, (table) => [
  index("outbox_attempts_event_idx").on(table.organizationId, table.eventId, table.createdAt),
  check("outbox_attempts_outcome_check", sql`${table.outcome} in ('delivered','retryable','dead_letter','unknown')`),
  foreignKey({ columns: [table.organizationId, table.eventId], foreignColumns: [transactionOutbox.organizationId, transactionOutbox.eventId], name: "outbox_attempt_event_fk" }),
  pgPolicy("outbox_attempts_current_tenant_select", {
    for: "select",
    using: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
  pgPolicy("outbox_attempts_current_tenant_insert", {
    for: "insert",
    withCheck: sql`"organization_id"=nullif(current_setting('app.organization_id',true),'')`,
  }),
]).enableRLS();
