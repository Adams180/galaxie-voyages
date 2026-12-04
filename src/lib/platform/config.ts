import "server-only";

export const emailAddress = /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/;
export const emailList = (value?: string) => [...new Set((value ?? "").split(",").map((email) => email.trim().toLowerCase()).filter((email) => emailAddress.test(email)))];
export const redisConfig = () => {
  const url = process.env.KV_REST_API_URL || process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN || process.env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  try {
    const endpoint = new URL(url);
    if (endpoint.protocol === "https:" || (!process.env.VERCEL && endpoint.protocol === "http:" && endpoint.hostname === "127.0.0.1")) return { url, token };
  } catch { /* invalid URL */ }
  return null;
};

function sender(value?: string) {
  if (!value || /[\r\n]/.test(value)) return null;
  const address = (value.match(/<([^<>]+)>$/)?.[1] ?? value).trim().toLowerCase();
  const domain = address.split("@").at(-1) ?? "";
  const expected = process.env.GV_VERIFIED_SENDER_DOMAIN?.trim().toLowerCase();
  if (!emailAddress.test(address) || !expected || domain !== expected || domain === "resend.dev" || domain.endsWith(".resend.dev")) return null;
  return value;
}

export const authSender = () => sender(process.env.AUTH_EMAIL_FROM);
export function contactMail() {
  const from = sender(process.env.CONTACT_FROM);
  const to = process.env.CONTACT_TO?.trim();
  const key = process.env.RESEND_API_KEY;
  return from && to && emailAddress.test(to) && key ? { from, to, key } : null;
}

export function fixtureMailbox() {
  if (process.env.VERCEL || process.env.GV_FIXTURE !== "local") return null;
  try {
    const url = new URL(process.env.GV_FIXTURE_MAILBOX ?? "");
    return url.protocol === "http:" && url.hostname === "127.0.0.1" && url.pathname === "/mail" ? url : null;
  } catch { return null; }
}

export function recoveryReady() {
  if (!process.env.GV_DATABASE_URL || !/^[a-fA-F0-9]{64}$/.test(process.env.GV_PRIVATE_DATA_KEY ?? "")) return false;
  if (!process.env.VERCEL && process.env.GV_FIXTURE === "local") return true;
  const period=Number(process.env.GV_RECOVERY_RETENTION_DAYS);
  return process.env.GV_RECOVERY_APPROVED==="true" && !!process.env.GV_PRIVATE_SCAN_TOKEN &&
    process.env.GV_PRIVATE_SCAN_URL?.startsWith("https://")===true && Number.isInteger(period)&&period>=1&&period<=3650;
}

export const configured = () => [
  ["AUTH_SECRET", (process.env.AUTH_SECRET?.length ?? 0) >= 32],
  ["AUTH_URL", process.env.AUTH_URL?.startsWith("https://")===true],
  ["NEWS_PUBLISHER_EMAILS", emailList(process.env.NEWS_PUBLISHER_EMAILS).length === 2],
  ["NEWS_REVOKED_EMAILS", process.env.NEWS_REVOKED_EMAILS !== undefined],
  ["RESEND_API_KEY", !!process.env.RESEND_API_KEY],
  ["AUTH_EMAIL_FROM", !!authSender()],
  ["CONTACT_FROM + CONTACT_TO", !!contactMail()],
  ["KV_REST_API_URL + KV_REST_API_TOKEN (Upstash equivalents)", !!redisConfig()],
  ["BLOB_READ_WRITE_TOKEN", !!process.env.BLOB_READ_WRITE_TOKEN],
  ["GV_DATABASE_URL", !!process.env.GV_DATABASE_URL],
  ["GV_PRIVATE_DATA_KEY", /^[a-fA-F0-9]{64}$/.test(process.env.GV_PRIVATE_DATA_KEY ?? "")],
  ["GV_PRIVATE_SCAN_URL + GV_PRIVATE_SCAN_TOKEN", process.env.GV_PRIVATE_SCAN_URL?.startsWith("https://")===true&&!!process.env.GV_PRIVATE_SCAN_TOKEN],
  ["GV_RECOVERY_RETENTION_DAYS", Number(process.env.GV_RECOVERY_RETENTION_DAYS)>=1],
  ["GV_RECOVERY_APPROVED", recoveryReady()],
] as const;
