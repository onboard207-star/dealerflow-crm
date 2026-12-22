/**
 * Source-grounded contract for the additive customer geography and marketing
 * audience workstream. Persistence is intentionally left to the next reviewed
 * migration; these helpers keep normalization and authorization deterministic
 * without inventing a second customer or marketing service.
 */
export interface CustomerGeography {
  readonly organizationId: string;
  readonly customerId: string;
  readonly locationId?: string;
  readonly postalCode: string;
  readonly city?: string;
  readonly regionCode?: string;
  readonly countryCode: string;
}

export interface MarketingAudienceRule {
  readonly geography?: { readonly postalCodes?: readonly string[]; readonly regionCodes?: readonly string[] };
  readonly vehicle?: { readonly ids?: readonly string[]; readonly makes?: readonly string[] };
  readonly ownershipDurationDays?: { readonly min?: number; readonly max?: number };
  readonly dealTypes?: readonly ("cash" | "finance" | "lease")[];
  readonly engagementKinds?: readonly string[];
  readonly purchaseReadiness?: readonly ("low" | "medium" | "high")[];
  readonly lifecycle?: readonly ("prospect" | "engaged" | "appointment" | "negotiation" | "sold" | "retained")[];
}

export interface MarketingAudienceDefinition {
  readonly organizationId: string;
  /** Location scope is the default. Organization scope requires an explicit capability. */
  readonly scope?: "location" | "organization";
  readonly locationId?: string;
  readonly audienceKey: string;
  readonly version: number;
  readonly rule: MarketingAudienceRule;
  readonly active: boolean;
}

export interface MarketingAudienceActivation {
  readonly organizationId: string;
  readonly actorLocationId?: string;
  readonly capabilities: readonly string[];
  /** Set only after the communication consent matrix has been evaluated. */
  readonly consentValidated: boolean;
}

export interface MarketingAudienceCustomer {
  readonly geography?: CustomerGeography;
  readonly lifecycle: string;
  readonly vehicle?: { readonly id: string; readonly make?: string };
  readonly ownershipDurationDays?: number;
  readonly dealType?: "cash" | "finance" | "lease";
  readonly engagementKinds?: readonly string[];
  readonly purchaseReadiness?: "low" | "medium" | "high";
  readonly consent: {
    readonly organizationId: string;
    readonly customerId: string;
    readonly locationId?: string;
    readonly purpose: "marketing";
    readonly granted: boolean;
  };
}

export function normalizePostalCode(value: string, countryCode = "US"): string {
  const normalizedCountry = countryCode.trim().toUpperCase();
  const normalized = value.trim().toUpperCase().replace(/\s+/g, " ");
  if (normalizedCountry === "US") {
    const digits = normalized.replace(/-/g, "");
    if (!/^\d{5}(?:\d{4})?$/.test(digits)) throw new Error("A US postal code must contain five or nine digits.");
    return digits.length === 9 ? `${digits.slice(0, 5)}-${digits.slice(5)}` : digits;
  }
  if (!/^[A-Z0-9][A-Z0-9 -]{1,10}[A-Z0-9]$/.test(normalized)) throw new Error("Postal code is invalid for the supplied country.");
  return normalized;
}

export function assertAudienceScope(
  definition: MarketingAudienceDefinition,
  organizationId: string,
  authorization: { readonly actorLocationId?: string; readonly capabilities?: readonly string[] } = {},
): void {
  if (definition.organizationId !== organizationId) throw new Error("Marketing audience is outside the organization scope.");
  if (!/^aud_[a-z0-9_-]{6,64}$/.test(definition.audienceKey)) throw new Error("Marketing audience key is invalid.");
  if (!Number.isInteger(definition.version) || definition.version < 1) throw new Error("Marketing audience version is invalid.");
  const scope = definition.scope ?? "location";
  if (scope === "organization") {
    if (!(authorization.capabilities ?? []).includes("marketing.audience.organization")) {
      throw new Error("Organization-wide marketing audience capability is required.");
    }
  } else {
    if (!definition.locationId) throw new Error("Location-scoped marketing audiences require a location.");
    if (authorization.actorLocationId && authorization.actorLocationId !== definition.locationId) {
      throw new Error("Marketing audience is outside the actor location scope.");
    }
  }
}

export function assertAudienceActivation(definition: MarketingAudienceDefinition, activation: MarketingAudienceActivation): void {
  assertAudienceScope(definition, activation.organizationId, activation);
  if (!activation.consentValidated) throw new Error("Communication consent must be validated before campaign activation.");
}

export function matchesAudience(input: { geography?: CustomerGeography; lifecycle: string }, definition: MarketingAudienceDefinition): boolean {
  if (!definition.active) return false;
  if ((definition.scope ?? "location") === "location" && (!definition.locationId || input.geography?.locationId !== definition.locationId)) return false;
  const geographyRule = definition.rule.geography;
  if (geographyRule?.postalCodes?.length && (!input.geography || !geographyRule.postalCodes.includes(input.geography.postalCode))) return false;
  if (geographyRule?.regionCodes?.length && (!input.geography?.regionCode || !geographyRule.regionCodes.includes(input.geography.regionCode))) return false;
  if (definition.rule.lifecycle?.length && !definition.rule.lifecycle.includes(input.lifecycle as never)) return false;
  return true;
}

export function matchesAudienceProfile(input: MarketingAudienceCustomer, definition: MarketingAudienceDefinition): boolean {
  if (!matchesAudience(input, definition)) return false;
  const rule = definition.rule;
  if (rule.vehicle?.ids?.length && (!input.vehicle || !rule.vehicle.ids.includes(input.vehicle.id))) return false;
  if (rule.vehicle?.makes?.length && (!input.vehicle?.make || !rule.vehicle.makes.includes(input.vehicle.make))) return false;
  if (rule.ownershipDurationDays && (input.ownershipDurationDays === undefined || (rule.ownershipDurationDays.min !== undefined && input.ownershipDurationDays < rule.ownershipDurationDays.min) || (rule.ownershipDurationDays.max !== undefined && input.ownershipDurationDays > rule.ownershipDurationDays.max))) return false;
  if (rule.dealTypes?.length && (!input.dealType || !rule.dealTypes.includes(input.dealType))) return false;
  if (rule.engagementKinds?.length && (!input.engagementKinds || !rule.engagementKinds.some((kind) => input.engagementKinds?.includes(kind)))) return false;
  if (rule.purchaseReadiness?.length && (!input.purchaseReadiness || !rule.purchaseReadiness.includes(input.purchaseReadiness))) return false;
  return true;
}

/** Evaluates one authorized customer for a campaign without bypassing consent. */
export function evaluateAudienceMembership(
  customer: MarketingAudienceCustomer,
  definition: MarketingAudienceDefinition,
  activation: MarketingAudienceActivation,
): boolean {
  assertAudienceActivation(definition, activation);
  if (customer.consent.organizationId !== definition.organizationId || customer.consent.purpose !== "marketing" || !customer.consent.granted) return false;
  if (customer.geography && customer.geography.organizationId !== definition.organizationId) return false;
  if ((definition.scope ?? "location") === "location" && customer.consent.locationId && customer.consent.locationId !== definition.locationId) return false;
  return matchesAudienceProfile(customer, definition);
}
