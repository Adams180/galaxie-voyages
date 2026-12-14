import "server-only";
import { createHmac } from "node:crypto";
import NextAuth from "next-auth";
import Resend from "next-auth/providers/resend";
import type { Session } from "next-auth";
import type { VerificationToken } from "next-auth/adapters";
import { UpstashRedisAdapter } from "@auth/upstash-redis-adapter";
import { Redis } from "@upstash/redis";
import { acceptSignIn, canAuthenticate, publisherAllowlist, resolveActor } from "./platform/accounts";
import { authSender, fixtureMailbox, redisConfig } from "./platform/config";
import { globalScope, hasCapability } from "./platform/permissions";

export { publisherAllowlist, revokedEmails } from "./platform/accounts";

const settings = redisConfig();
const redis = settings ? new Redis(settings) : null;
const maxAge = 8 * 60 * 60;
const linkAge = 15 * 60;
const from = authSender();
const apiKey = process.env.RESEND_API_KEY;
const baseAdapter = redis ? UpstashRedisAdapter(redis) : undefined;
export const authConfigured = !!(redis && (process.env.AUTH_SECRET?.length ?? 0) >= 32 &&
  from && (apiKey || fixtureMailbox()) && (publisherAllowlist.length || process.env.GV_DATABASE_URL) &&
  (!process.env.VERCEL || process.env.AUTH_URL?.startsWith("https://")));

type SessionClock = Session & { gvIssuedAt?: number };

function verificationKey(identifier: string, token: string) {
  const digest=createHmac("sha256",process.env.AUTH_SECRET!).update(identifier).update("\0").update(token).digest("hex");
  return `gv:auth:verification:${digest}`;
}

export const { handlers, auth, signIn, signOut } = NextAuth({
  adapter: baseAdapter && redis ? {
    ...baseAdapter,
    async createVerificationToken(token) {
      await redis.set(verificationKey(token.identifier,token.token),token,{ex:linkAge});
      return token;
    },
    async useVerificationToken({identifier,token}) {
      const saved = await redis.getdel<Omit<VerificationToken,"expires"> & {expires:string}>(verificationKey(identifier,token));
      if (!saved) return null;
      const expires=new Date(saved.expires);
      if (!await canAuthenticate(identifier,new Date(expires.getTime()-linkAge*1000))) return null;
      return {...saved,expires};
    },
  } : undefined,
  session: { strategy: "database", maxAge, updateAge: maxAge + 1 },
  trustHost: true,
  providers: [
    Resend({
      apiKey: apiKey || "unconfigured",
      from: from ?? "unconfigured@example.invalid",
      maxAge: linkAge,
      async sendVerificationRequest({ identifier, url }) {
        if (!authConfigured || !redis || !await canAuthenticate(identifier)) throw new Error("Email sign-in unavailable");
        if (process.env.VERCEL && new URL(url).origin !== new URL(process.env.AUTH_URL!).origin) throw new Error("Email sign-in origin mismatch");
        const bucket = createHmac("sha256", process.env.AUTH_SECRET!).update(identifier).digest("hex");
        const count = await redis.eval<[], number>(
          "local n=redis.call('INCR',KEYS[1]); if n==1 then redis.call('EXPIRE',KEYS[1],900) end; return n",
          [`gv:auth:rate:${bucket}`], [],
        );
        if (count > 4) throw new Error("Email sign-in rate limit");
        const fixture = fixtureMailbox();
        const matchingFrom = from!;
        const result = await fetch(fixture ?? "https://api.resend.com/emails", {
          method: "POST",
          redirect: "error",
          signal: AbortSignal.timeout(5000),
          headers: { "Content-Type": "application/json", ...(!fixture ? { Authorization: `Bearer ${apiKey}` } : {}) },
          body: JSON.stringify({
            from: matchingFrom, to: [identifier], subject: "Galaxie Voyages · Connexion / Sign in",
            text: `Lien à usage unique, valable 15 minutes. / One-time link, valid for 15 minutes.\n\n${url}`,
          }),
        });
        if (!result.ok) throw new Error("Email sign-in unavailable");
      },
    }),
  ],
  callbacks: {
    redirect({url,baseUrl}) {
      try {
        const origin=new URL(process.env.AUTH_URL||baseUrl).origin;
        const target=new URL(url,origin);
        if (target.origin===origin && /^\/(fr|en)\/(admin|newsroom)(\/signin)?$/.test(target.pathname)) return target.href;
        return new URL("/fr/admin",origin).href;
      } catch {
        return new URL("/fr/admin",baseUrl).href;
      }
    },
    async signIn({ user, email }) {
      try {
        return authConfigured && !!user.email && await acceptSignIn(user.email.toLowerCase(), email?.verificationRequest === true);
      } catch { return false; }
    },
    async session({ session, user }) {
      const expires = new Date(session.expires).toISOString();
      const time = Date.parse(expires) - maxAge * 1000;
      const issued = time <= Date.now() + 1000 ? time : null;
      const actor = user.email ? await resolveActor(user.email.toLowerCase(),issued).catch(() => null) : null;
      const publicSession: SessionClock = actor
        ? { expires, user: { name: actor.name, email: actor.email }, gvIssuedAt: issued ?? undefined }
        : { expires };
      return publicSession;
    },
  },
});

export async function currentActor() {
  try {
    const session: SessionClock | null = await auth();
    const email = session?.user?.email?.toLowerCase();
    return email ? await resolveActor(email, session?.gvIssuedAt ?? null) : null;
  } catch { return null; }
}

export async function currentPublisher() {
  const actor = await currentActor();
  return actor && hasCapability(actor, "news", globalScope) ? actor : null;
}

export async function currentModerator() {
  const actor = await currentActor();
  return actor && hasCapability(actor, "moderate", globalScope) ? actor : null;
}
