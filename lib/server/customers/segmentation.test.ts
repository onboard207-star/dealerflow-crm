import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { assertAudienceActivation, assertAudienceScope, evaluateAudienceMembership, matchesAudience, normalizePostalCode } from "./segmentation";

describe("customer geography and audience contracts", () => {
  it("normalizes US ZIP and ZIP+4 values without losing geographic precision", () => {
    expect(normalizePostalCode("02108")).toBe("02108");
    expect(normalizePostalCode("02108-1234")).toBe("02108-1234");
  });

  it("rejects invalid postal codes and cross-organization audience definitions", () => {
    expect(() => normalizePostalCode("2108")).toThrow();
    expect(() => assertAudienceScope({ organizationId: "org_other", locationId: "loc_main", audienceKey: "aud_boston01", version: 1, rule: {}, active: true }, "org_dealerflow")).toThrow();
  });

  it("matches only active, organization-scoped lifecycle and geography rules", () => {
    const definition = { organizationId: "org_dealerflow", locationId: "loc_main", audienceKey: "aud_boston01", version: 1, rule: { geography: { postalCodes: ["02108"] }, lifecycle: ["engaged"] as const }, active: true };
    assertAudienceScope(definition, "org_dealerflow", { actorLocationId: "loc_main" });
    expect(matchesAudience({ geography: { organizationId: "org_dealerflow", customerId: "cus_demo01", locationId: "loc_main", postalCode: "02108", countryCode: "US" }, lifecycle: "engaged" }, definition)).toBe(true);
    expect(matchesAudience({ geography: { organizationId: "org_dealerflow", customerId: "cus_demo01", locationId: "loc_main", postalCode: "10001", countryCode: "US" }, lifecycle: "engaged" }, definition)).toBe(false);
  });

  it("defaults to location scope, gates organization scope, and requires consent before activation", () => {
    const locationAudience = { organizationId: "org_dealerflow", locationId: "loc_main", audienceKey: "aud_local01", version: 1, rule: {}, active: true } as const;
    expect(() => assertAudienceActivation(locationAudience, { organizationId: "org_dealerflow", actorLocationId: "loc_main", capabilities: [], consentValidated: false })).toThrow("consent");
    const organizationAudience = { organizationId: "org_dealerflow", scope: "organization" as const, audienceKey: "aud_group01", version: 1, rule: {}, active: true };
    expect(() => assertAudienceScope(organizationAudience, "org_dealerflow", { capabilities: [] })).toThrow("Organization-wide");
    expect(() => assertAudienceActivation(organizationAudience, { organizationId: "org_dealerflow", capabilities: ["marketing.audience.organization"], consentValidated: false })).toThrow("consent");
    expect(() => assertAudienceActivation(organizationAudience, { organizationId: "org_dealerflow", capabilities: ["marketing.audience.organization"], consentValidated: true })).not.toThrow();
  });

  it("requires a granted marketing consent for each audience member", () => {
    const definition = { organizationId: "org_dealerflow", locationId: "loc_main", audienceKey: "aud_marketing01", version: 1, rule: { geography: { postalCodes: ["02108"] } }, active: true } as const;
    const activation = { organizationId: "org_dealerflow", actorLocationId: "loc_main", capabilities: [], consentValidated: true } as const;
    const customer = { geography: { organizationId: "org_dealerflow", customerId: "cus_1", locationId: "loc_main", postalCode: "02108", countryCode: "US" }, lifecycle: "engaged", consent: { organizationId: "org_dealerflow", customerId: "cus_1", locationId: "loc_main", purpose: "marketing" as const, granted: true } };
    expect(evaluateAudienceMembership(customer, definition, activation)).toBe(true);
    expect(evaluateAudienceMembership({ ...customer, consent: { ...customer.consent, granted: false } }, definition, activation)).toBe(false);
    expect(evaluateAudienceMembership({ ...customer, consent: { ...customer.consent, locationId: "loc_other" } }, definition, activation)).toBe(false);
    expect(evaluateAudienceMembership({ ...customer, consent: { ...customer.consent, locationId: undefined } }, definition, activation)).toBe(false);
  });

  it("combines geography, vehicle, ownership duration, deal type, engagement and readiness", () => {
    const definition = { organizationId: "org_dealerflow", locationId: "loc_main", audienceKey: "aud_ready01", version: 1, rule: { geography: { postalCodes: ["02108"] }, vehicle: { makes: ["Honda"] }, ownershipDurationDays: { min: 365 }, dealTypes: ["finance"] as const, engagementKinds: ["service"], purchaseReadiness: ["high"] as const }, active: true } as const;
    const activation = { organizationId: "org_dealerflow", actorLocationId: "loc_main", capabilities: [], consentValidated: true } as const;
    const customer = { geography: { organizationId: "org_dealerflow", customerId: "cus_1", locationId: "loc_main", postalCode: "02108", countryCode: "US" }, lifecycle: "retained", vehicle: { id: "veh_1", make: "Honda" }, ownershipDurationDays: 420, dealType: "finance" as const, engagementKinds: ["service"], purchaseReadiness: "high" as const, consent: { organizationId: "org_dealerflow", customerId: "cus_1", locationId: "loc_main", purpose: "marketing" as const, granted: true } };
    expect(evaluateAudienceMembership(customer, definition, activation)).toBe(true);
    expect(evaluateAudienceMembership({ ...customer, purchaseReadiness: "medium" }, definition, activation)).toBe(false);
  });

  it("verifies the generated persistent geography/audience DDL safeguards", () => {
    const candidate = readFileSync(resolve(process.cwd(), "drizzle/0077_customer_geography_audiences.sql"), "utf8");
    expect(candidate).toContain("ALTER TABLE \"customers\"");
    expect(candidate).toContain("customer_marketing_audiences_current_tenant");
    expect(candidate).toContain("customer_marketing_audience_members_same_org_customer_fk");
    expect(candidate).toContain("customer_marketing_audiences_creator_membership_fk");
    expect(candidate).toContain("customer_marketing_audiences_location_fk");
    expect(candidate).toContain("\"scope\"='location'");
    expect(candidate).toContain("FORCE ROW LEVEL SECURITY");
  });
});
