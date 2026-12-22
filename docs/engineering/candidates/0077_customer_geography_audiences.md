# Migration 0077 integration candidate

`drizzle/0077_customer_geography_audiences.sql` and its generated
`drizzle/meta/0077_snapshot.json` are the reviewed forward migration
candidate. They were generated from the canonical schema with pinned
Drizzle tooling using the valid 0076 snapshot as the immediate predecessor.
They do not reconstruct or replace the missing historical 0072–0074
snapshots; those remain a separate provenance gap documented in
`docs/engineering/DRIZZLE_SNAPSHOT_RECONCILIATION_0072_0074.md`.

## Canonical integration

- Extend the existing `customers` table with `postal_code`, `city`,
  `region_code` and `country_code`; do not create a customer copy.
- Persist audiences in `customer_marketing_audiences` and memberships in
  `customer_marketing_audience_members`.
- Require composite organization/location and organization/customer foreign
  keys, location scope by default, and explicit organization-wide capability.
- Preserve `FORCE ROW LEVEL SECURITY` and current-tenant `USING`/`WITH CHECK`
  policies.
- Keep marketing consent validation in the existing communication-consent
  service before activation or membership projection. The database migration
  must not grant communication privileges or bypass consent.

## Rollback and validation

The candidate was generated from the canonical Drizzle schema in an isolated
directory with the valid 0076 snapshot as its immediate predecessor. This is a
forward candidate only; it does not resolve the missing 0072–0074 snapshot
provenance. Final migration-integrity acceptance remains gated on an
authoritative export or independently reviewed historical reconstruction. A
controlled PostgreSQL 16/18 run must verify fresh-database creation, tenant
crossing rejection, location scope, organization-wide capability, creator
membership, duplicate membership prevention, consent-gated activation and
rollback on partial failure. No existing customer records may be replayed or
modified during that run.

The nine mandatory live scenarios are implemented in
`lib/server/database/customer-geography-audience-runtime.test.ts` and run
through the existing PostgreSQL matrix by
`scripts/postgres-runtime-geography-audience-acceptance.mjs`. They remain
unexecuted until controlled disposable validation.

Persistent segmentation is not runtime-accepted until the disposable
PostgreSQL 16/18 matrix below passes. The SQL is additive and the historical
0072–0076 SQL files remain byte-for-byte unchanged.
