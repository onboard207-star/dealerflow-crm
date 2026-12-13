# Batch 09B.1 runtime acceptance harness

This harness is test-only and runs only inside the disposable PostgreSQL 16/18
matrix. It never targets Render, staging, production, or an existing database.

## Fixture contract

`postgres-runtime-fixtures.mjs` creates two deterministic organizations:
`org_batch09b_alpha` and `org_batch09b_beta`. Each organization owns one UTC
location, one synthetic verified user, one active all-location membership, one
customer, and one lead. The lead has an organization-scoped idempotency key.
All identifiers use the `*_batch09b_*` namespace and all email values use
`example.invalid`. Bootstrap uses only `PGBOOTSTRAP_USER`; application tests
receive only the restricted `dealerflow_app` connection string. Cleanup deletes
the organizations and their dependent fixture rows in the disposable database.

The bootstrap guard requires `CI=true`, `POSTGRES_FIXTURE_AUTHORIZED=1`,
`PGHOST=127.0.0.1`, `PGDATABASE=dealerflow_test`, and forbids `DATABASE_URL`.
The runtime guard requires `CI=true`, `POSTGRES_RUNTIME_ACCEPTANCE=1`, the same
loopback database target, and an application-role URL containing
`@127.0.0.1:`.

## Runtime classifications

- `postgres-runtime-acceptance.mjs`: live PostgreSQL checks (tenant RLS,
  restricted-role rejection, role-assumption rejection, competing row locks,
  and durable idempotency count).
- `batch09b-acceptance.test.ts`: static source assertions only; it is not live
  database acceptance.
- Rollback/ambiguous-commit fault injection remains simulated/static only in
  this batch. Network-level failures and durable receipt reconciliation require
  the existing transaction-fault architecture and are explicitly NOT RUN.

Runtime test failure is fail-closed in the CI workflow; a missing database or
skipped fixture/acceptance step cannot produce a successful job.

The durable idempotency assertion restores transaction-local tenant context
after any prior rollback. PostgreSQL `COUNT(*)::int` is normalized strictly and
must equal exactly one; missing, malformed, negative, zero, and duplicate counts
fail the acceptance check.
