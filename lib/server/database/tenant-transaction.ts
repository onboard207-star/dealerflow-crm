export interface TenantDatabaseContext {
  userId: string;
  organizationId: string;
}

export interface DatabaseClient {
  query(queryText: string, values?: readonly unknown[]): Promise<unknown>;
  /** Passing an error asks node-postgres to discard the client instead of returning it to the pool. */
  release(error?: Error): void;
}

export interface DatabasePool {
  connect(): Promise<DatabaseClient>;
}

export class TenantDatabaseContextError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "TenantDatabaseContextError";
  }
}

/** A commit transport error has an unknown outcome and must never be blindly retried. */
export class TransactionCommitUnknownError extends Error {
  readonly outcome = "unknown" as const;
  readonly reconciliationRequired = true as const;

  constructor(cause: unknown) {
    super("Transaction commit outcome is unknown; reconcile its durable receipt before retrying.", { cause });
    this.name = "TransactionCommitUnknownError";
  }
}

export async function withTenantDatabaseContext<Result>(
  pool: DatabasePool,
  context: TenantDatabaseContext,
  operation: (client: DatabaseClient) => Promise<Result>,
): Promise<Result> {
  assertDatabaseContext(context);
  const client = await pool.connect();
  let clientDiscarded = false;
  let commitAttempted = false;

  try {
    await client.query("BEGIN");
    await client.query(
      "SELECT set_config('app.user_id', $1, true), set_config('app.organization_id', $2, true)",
      [context.userId, context.organizationId],
    );
    const result = await operation(client);
    commitAttempted = true;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (commitAttempted) {
      clientDiscarded = true;
      const unknown = new TransactionCommitUnknownError(error);
      client.release(unknown);
      throw unknown;
    }
    const rollbackError = await rollbackQuietly(client);
    if (rollbackError) {
      clientDiscarded = true;
      client.release(rollbackError);
      throw error;
    }
    throw error;
  } finally {
    // A client discarded above must not be released back into the pool a second time.
    // node-postgres tolerates repeated release calls, but keeping this path explicit
    // protects alternate pool implementations used by tests and workers.
    if (!clientDiscarded) client.release();
  }
}

export async function withUserDatabaseContext<Result>(
  pool: DatabasePool,
  userId: string,
  operation: (client: DatabaseClient) => Promise<Result>,
): Promise<Result> {
  assertUserId(userId);
  const client = await pool.connect();
  let clientDiscarded = false;
  let commitAttempted = false;
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.user_id', $1, true)", [userId]);
    const result = await operation(client);
    commitAttempted = true;
    await client.query("COMMIT");
    return result;
  } catch (error) {
    if (commitAttempted) {
      clientDiscarded = true;
      const unknown = new TransactionCommitUnknownError(error);
      client.release(unknown);
      throw unknown;
    }
    const rollbackError = await rollbackQuietly(client);
    if (rollbackError) {
      clientDiscarded = true;
      client.release(rollbackError);
      throw error;
    }
    throw error;
  } finally {
    if (!clientDiscarded) client.release();
  }
}

function assertDatabaseContext(context: TenantDatabaseContext): void {
  assertUserId(context.userId);

  if (!/^org_[a-z0-9_-]{6,64}$/.test(context.organizationId)) {
    throw new TenantDatabaseContextError("A valid organization ID is required.");
  }
}

function assertUserId(userId: string): void {
  if (!/^usr_[a-z0-9_-]{6,64}$/.test(userId)) {
    throw new TenantDatabaseContextError("A valid authenticated user ID is required.");
  }
}

async function rollbackQuietly(client: DatabaseClient): Promise<Error | undefined> {
  try {
    await client.query("ROLLBACK");
    return undefined;
  } catch {
    // The caller preserves the original operation failure while marking this client
    // unusable so it cannot be returned to the pool in an indeterminate state.
    return new Error("Database rollback failed; client was discarded.");
  }
}
