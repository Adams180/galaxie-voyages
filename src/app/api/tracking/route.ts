import { createHmac } from "node:crypto";
import { isIP } from "node:net";
import { Redis } from "@upstash/redis";
import { publicTrackingResult, trackingKind } from "@/lib/tracking-model";

export const runtime = "nodejs";

const responseHeaders = { "Cache-Control": "no-store", "Referrer-Policy": "no-referrer" };
const miss = () => Response.json({ code: "tracking_not_found" }, { status: 404, headers: responseHeaders });
const unavailable = () => Response.json({ code: "tracking_unavailable" }, { status: 503, headers: responseHeaders });

const countRequest = "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],60) end; return n";

async function limitedText(body: ReadableStream<Uint8Array> | null, maxBytes: number): Promise<string> {
  if (!body) throw new Error("body absent");
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let bytes = 0;
  let text = "";
  for (;;) {
    const { value, done } = await reader.read();
    if (done) return text + decoder.decode();
    bytes += value.byteLength;
    if (bytes > maxBytes) {
      await reader.cancel();
      throw new Error("body limit");
    }
    text += decoder.decode(value, { stream: true });
  }
}

export async function POST(request: Request) {
  if (process.env.COURIER_TRACKING_ENABLED !== "1") return miss();
  const origin = request.headers.get("origin");
  if (origin && origin !== new URL(request.url).origin) return miss();
  const url = process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL;
  const token = process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN;
  const rateKey = process.env.COURIER_TRACKING_RATE_KEY;
  if (!url || !token || !rateKey || rateKey.length < 32) return unavailable();
  try {
    const redis = new Redis({ url, token });
    // Outside the Vercel ingress, use a shared bucket instead of trusting request headers.
    const header = process.env.VERCEL === "1" ? request.headers.get("x-vercel-forwarded-for") : null;
    const peer = header && isIP(header) ? header : "shared";
    const digest = createHmac("sha256", rateKey).update(peer).digest("hex");
    const count = await redis.eval<[], number>(countRequest, [`rl:tracking:${digest}`], []);
    if (!Number.isSafeInteger(count) || count < 1) return unavailable();
    if (count > 12) return Response.json({ code: "tracking_rate_limited" }, {
      status: 429, headers: { ...responseHeaders, "Retry-After": "60" },
    });
  } catch {
    return unavailable();
  }
  let input: unknown;
  try {
    input = JSON.parse(await limitedText(request.body, 512));
  } catch {
    return miss();
  }
  const reference = typeof input === "object" && input ? (input as Record<string, unknown>).reference : null;
  const kind = trackingKind(reference);
  if (!kind) return miss();
  try {
    const central = new URL(process.env.COURIER_TRACKING_CENTRAL_ORIGIN ?? "");
    if (central.protocol !== "https:" || central.port || central.username || central.password
      || central.pathname !== "/" || central.search || central.hash) return unavailable();
    const path = kind === "parcel" ? "/api/v1/public/courier-tracking/resolve" : "/api/v1/public/courier-tracking/baggage/resolve";
    const tracked = await fetch(new URL(path, central), {
      method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: reference }),
      cache: "no-store", redirect: "error", signal: AbortSignal.timeout(6500),
    });
    if (tracked.status === 404) return miss();
    if (tracked.status === 429) return Response.json({ code: "tracking_rate_limited" }, {
      status: 429, headers: { ...responseHeaders, "Retry-After": "60" },
    });
    if (!tracked.ok) return unavailable();
    const data = publicTrackingResult(kind, JSON.parse(await limitedText(tracked.body, 16384)));
    return data ? Response.json(data, { headers: responseHeaders }) : unavailable();
  } catch {
    return unavailable();
  }
}
