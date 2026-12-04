import "server-only";
import { createCipheriv, createDecipheriv, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { PoolClient } from "pg";
import { PlatformError, database } from "./db";

function key() {
  const value = process.env.GV_PRIVATE_DATA_KEY ?? "";
  if (!/^[a-fA-F0-9]{64}$/.test(value)) throw new PlatformError("unavailable");
  return Buffer.from(value,"hex");
}
export function protect(value: Buffer, domain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm",key(),iv);
  cipher.setAAD(Buffer.from(domain));
  return Buffer.concat([iv,cipher.update(value),cipher.final(),cipher.getAuthTag()]);
}
export function reveal(encrypted: Buffer, domain: string) {
  const cipher = createDecipheriv("aes-256-gcm", key(), encrypted.subarray(0,12));
  cipher.setAAD(Buffer.from(domain));
  cipher.setAuthTag(encrypted.subarray(-16));
  return Buffer.concat([cipher.update(encrypted.subarray(12,-16)),cipher.final()]);
}
export const seal = (value: unknown, domain: string) => protect(Buffer.from(JSON.stringify(value)),domain);
export const unseal = <T>(encrypted: Buffer | null, domain: string) => encrypted ? JSON.parse(reveal(encrypted,domain).toString("utf8")) as T : null;
export const digest = (domain: string, value: string) => createHmac("sha256",key()).update(domain).update("\0").update(value).digest();
export const reference = (prefix: string) => prefix + "-" + randomBytes(10).toString("hex").toUpperCase();

export async function consumeRate(request: Request, purpose: string, maximum: number) {
  const forwarded = process.env.VERCEL ? request.headers.get("x-vercel-forwarded-for") : null;
  const bucket = digest("rate:" + purpose, forwarded?.split(",")[0].trim().slice(0,80) || "local");
  const result = await database().query<{count:number}>(`INSERT INTO gv.public_rate(bucket,window_start,count)
    VALUES ($1,date_trunc('hour',now()),1) ON CONFLICT (bucket,window_start)
    DO UPDATE SET count=gv.public_rate.count+1 RETURNING count`, [bucket]);
  if (result.rows[0].count>maximum) throw new PlatformError("limited");
}

export async function receipt(db: PoolClient, purpose: string, token: string, value: unknown, newReference: string) {
  const tokenHash = digest("request-token:" + purpose, token);
  const bodyHash = digest("request-body:" + purpose, JSON.stringify(value));
  const inserted = await db.query(`INSERT INTO gv.request_receipt(purpose,token_hash,body_hash,reference) VALUES ($1,$2,$3,$4)
    ON CONFLICT DO NOTHING RETURNING reference`, [purpose,tokenHash,bodyHash,newReference]);
  if (inserted.rowCount) return null;
  const existing = (await db.query<{reference:string;body_hash:Buffer}>(
    "SELECT reference,body_hash FROM gv.request_receipt WHERE purpose=$1 AND token_hash=$2", [purpose,tokenHash])).rows[0];
  if (!existing || !timingSafeEqual(existing.body_hash,bodyHash)) throw new PlatformError("conflict");
  return existing.reference;
}

export async function publicJson(request: Request): Promise<Record<string, unknown>> {
  const url = new URL(request.url);
  const origin = request.headers.get("origin");
  // Next may supply an internal request URL. Host is the browser-facing
  // authority. Vercel terminates HTTPS before forwarding to the function.
  const host = request.headers.get("host");
  const protocol = process.env.VERCEL ? "https:" : url.protocol;
  const browserOrigin = host ? `${protocol}//${host.toLowerCase()}` : url.origin;
  const mediaType = request.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  if (origin !== browserOrigin || mediaType !== "application/json") throw new PlatformError("invalid");
  const reader = request.body?.getReader();
  if (!reader) throw new PlatformError("invalid");
  const chunks: Uint8Array[] = [];
  let length = 0;
  try {
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      length += part.value.length;
      if (length>16_384) {
        await reader.cancel();
        throw new PlatformError("invalid");
      }
      chunks.push(part.value);
    }
    const result = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (!result || typeof result!=="object" || Array.isArray(result)) throw new PlatformError("invalid");
    return result;
  } catch { throw new PlatformError("invalid"); }
}

export function publicField(value: unknown, max: number, required = false) {
  const text = typeof value === "string" ? value.trim() : "";
  if ((required && !text) || text.length > max) throw new PlatformError("invalid");
  return text;
}

export function publicError(error: unknown) {
  const code = error instanceof PlatformError ? error.code : "unavailable";
  const status = code === "limited" ? 429 : code === "conflict" ? 409 : code === "invalid" ? 400 : 503;
  return Response.json({error:code},{status,headers:{"Cache-Control":"private, no-store"}});
}
