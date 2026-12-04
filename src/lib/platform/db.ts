import "server-only";
import { Pool, type PoolClient } from "pg";

export class PlatformError extends Error {
  constructor(readonly code: "invalid" | "denied" | "missing" | "conflict" | "unavailable" | "reauthenticate" | "limited" | "dependency") {
    super(code);
  }
}

let pool: Pool | undefined;
export function database() {
  const connectionString = process.env.GV_DATABASE_URL;
  if (!connectionString) throw new PlatformError("unavailable");
  if (process.env.VERCEL && new URL(connectionString).searchParams.get("sslmode") !== "verify-full") throw new PlatformError("unavailable");
  if (!pool) {
    pool = new Pool({ connectionString, max: 4, connectionTimeoutMillis: 2500, statement_timeout: 4500, query_timeout: 5500 });
    pool.on("error", () => console.error("Galaxie database connection lost."));
  }
  return pool;
}

export async function transaction<T>(operation: (client: PoolClient) => Promise<T>): Promise<T> {
  const client = await database().connect();
  let discard = false;
  try {
    await client.query("BEGIN");
    const result = await operation(client);
    await client.query("COMMIT");
    return result;
  } catch (error) {
    try {
      await client.query("ROLLBACK");
    } catch {
      discard = true;
    }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function audit(client: PoolClient, actor: string | null, action: string, subject: string | null, scope?: {agency_id?: string | null; itinerary_id?: string | null}) {
  return client.query("INSERT INTO gv.audit(actor,action,subject,agency_id,itinerary_id) VALUES ($1,$2,$3,$4,$5)",
    [actor, action, subject, scope?.agency_id ?? null, scope?.itinerary_id ?? null]);
}

export const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function id(value: unknown): string {
  if (typeof value !== "string" || !uuid.test(value)) throw new PlatformError("invalid");
  return value;
}
export function field(data: FormData, name: string, max: number, required = false) {
  const value = data.get(name);
  const result = typeof value === "string" ? value.trim() : "";
  if ((required && !result) || result.length > max) throw new PlatformError("invalid");
  return result;
}

export function revision(data: FormData) {
  const value = Number(field(data, "revision", 9, true));
  if (!Number.isSafeInteger(value) || value < 1) throw new PlatformError("invalid");
  return value;
}
