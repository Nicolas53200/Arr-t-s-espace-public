import { Pool, type PoolClient, type QueryResult, type QueryResultRow } from "pg";

let pool: Pool | undefined;

export function getPool(): Pool {
  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL doit être défini en mode backend.");
  }
  pool ??= new Pool({
    connectionString: process.env.DATABASE_URL,
    max: Number.parseInt(process.env.DB_POOL_MAX ?? "10", 10),
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: "actes360",
  });
  return pool;
}

export async function withTenantTransaction<T>(
  tenantId: string,
  operation: (client: PoolClient) => Promise<T>,
): Promise<T> {
  if (!tenantId) throw new Error("Un tenant authentifié est requis.");
  const client = await getPool().connect();
  try {
    await client.query("BEGIN");
    await client.query("SELECT set_config('app.current_tenant_id', $1, true)", [tenantId]);
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    await client.query("ROLLBACK");
    throw error;
  } finally {
    client.release();
  }
}

export async function closePool(): Promise<void> {
  if (!pool) return;
  const active = pool;
  pool = undefined;
  await active.end();
}

export async function tenantQuery<T extends QueryResultRow = QueryResultRow>(
  tenantId: string,
  sql: string,
  values: unknown[] = [],
): Promise<QueryResult<T>> {
  return withTenantTransaction(tenantId, (client) => client.query<T>(sql, values));
}

export type DbRow = QueryResultRow;
