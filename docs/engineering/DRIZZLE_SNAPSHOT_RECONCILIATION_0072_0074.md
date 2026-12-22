# Drizzle snapshot reconciliation: 0072–0074

## Evidence disposition

The repository contains the SQL migrations and journal entries for 0072,
0073 and 0074, but no corresponding snapshot files. `git log --all` and the
verified local engineering package search found no authoritative copies. The
existing 0075 and 0076 snapshots cannot be used as substitutes because their
`prevId` chain does not recover the missing metadata.

No historical snapshot is fabricated or rewritten by this workstream.

## Auditable forward strategy

1. Obtain an authoritative snapshot export from the historical repository or
   CI artifact owner, recording source URL, commit/archive digest and retrieval
   date.
2. If no original export exists, create an isolated reconstruction workspace
   from the immutable SQL revisions 0072–0074 plus the last verified pre-0072
   schema snapshot. Run the pinned Drizzle generator there and record the
   input commit, tool version, generated SQL, snapshot IDs and byte hashes.
3. Have an independent reviewer compare the reconstruction to every SQL object,
   constraint, index, RLS policy and journal entry. A reconstruction must be
   labelled reconstructed, never recovered.
4. Only after approval may the metadata be incorporated into the repository or
   used to generate 0077. Historical SQL remains byte-for-byte immutable.

## Current gate

The accepted disposable transaction runtime does not depend on these missing
metadata files. Migration 0077 was generated from the canonical schema using
the valid 0076 snapshot as its immediate `prevId` and is therefore a
forward-reconciliation candidate, not evidence that 0072–0074 metadata was
recovered. Final migration-integrity acceptance still requires either an
authoritative 0072–0074 export or an independently reviewed deterministic
reconstruction. The 0077 SQL and snapshot do not alter historical SQL or fill
those gaps.

## Reproducibility record

- Tool: pinned `drizzle-kit@0.31.10` from the repository lockfile.
- Generation command (isolated output):
  `drizzle-kit generate --dialect postgresql --schema lib/server/database/schema.ts --out drizzle --name customer_geography_audiences --prefix index`.
- The generated 0077 snapshot has 94 tables and `prevId` equal to the 0076
  snapshot id `41ce7731-7584-4ce7-9773-92a9c289d476`.
- A second isolated generation against the integrated 0077 snapshot reported
  `No schema changes, nothing to migrate`, so the candidate is reproducible
  without creating an unreviewed 0078 migration.
