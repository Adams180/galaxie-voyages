import "server-only";
import { Redis } from "@upstash/redis";
import { randomUUID } from "crypto";
import {
  type Article,
  type ArticleInput,
  type ArticleRevision,
  type ArticleStatus,
  type Locale,
  effectivelyPublished,
  legacyToArticle,
  mergePublicNews,
  slugify,
  translationFor,
} from "./newsroom-model";

export * from "./newsroom-model";

// Newsroom article store (Part B). Source of truth for news, backed by the
// existing Upstash Redis — no new service. Existing shared-token articles are
// migrated in without losing their IDs, content or publication date.
//
// Keys:
//   news:article:<id>   JSON Article
//   news:index          sorted set of ids, scored by createdAt (newest first)
//   news:slug:<slug>    id   (slug uniqueness + lookup)
//   news:migrated       "1"  once legacy import has run
//
// Legacy list "galaxie:news" (shared-token admin) is left intact for rollback.

const url =
  process.env.KV_REST_API_URL ?? process.env.UPSTASH_REDIS_REST_URL ?? "";
const token =
  process.env.KV_REST_API_TOKEN ?? process.env.UPSTASH_REDIS_REST_TOKEN ?? "";
const redis = url && token ? new Redis({ url, token }) : null;

export const newsroomReady = () => redis !== null;

const KEY = (id: string) => `news:article:${id}`;
const SLUG = (slug: string) => `news:slug:${slug}`;
const INDEX = "news:index";
const MIGRATED_IDS = "news:migrated:ids"; // tombstone set of imported legacy ids

// Atomic import: the migrated-id tombstone and new article become visible in
// one Redis operation. Crucially, a tombstoned (possibly deleted) article
// MUST NEVER be imported again even after an interrupted migration.
const IMPORT_LEGACY_ATOMIC = `
if redis.call("SISMEMBER", KEYS[1], ARGV[1]) == 1 then return 0 end
if redis.call("EXISTS", KEYS[2]) == 1 then
  redis.call("SADD", KEYS[1], ARGV[1])
  return 0
end
redis.call("SADD", KEYS[1], ARGV[1])
redis.call("SET", KEYS[2], ARGV[2])
redis.call("ZADD", KEYS[3], ARGV[3], ARGV[1])
return 1
`;
const SAVE_ARTICLE_ATOMIC = `
local existing = redis.call("GET", KEYS[1])
local slugOwner = redis.call("GET", KEYS[2])
if slugOwner ~= ARGV[2] then return 0 end
if existing then
  if tonumber(cjson.decode(existing).updatedAt) ~= tonumber(ARGV[1]) then
    if KEYS[2] ~= KEYS[4] and cjson.decode(existing).slug ~= ARGV[5] then redis.call("DEL", KEYS[2]) end
    return 0
  end
elseif ARGV[1] ~= "" then
  if KEYS[2] ~= KEYS[4] then redis.call("DEL", KEYS[2]) end
  return 0
end
redis.call("SET", KEYS[1], ARGV[3])
redis.call("ZADD", KEYS[3], ARGV[4], ARGV[2])
if KEYS[2] ~= KEYS[4] and redis.call("GET", KEYS[4]) == ARGV[2] then redis.call("DEL", KEYS[4]) end
return 1
`;
const parse = <T>(x: unknown): T =>
  typeof x === "string" ? (JSON.parse(x) as T) : (x as T);

/**
 * Reserve a unique slug atomically. Uses SET NX so two concurrent saves cannot
 * both claim the same slug; the owner (selfId) may keep its own slug.
 */
async function reserveSlug(desired: string, selfId: string): Promise<string> {
  if (!redis) return desired;
  for (let i = 0; i < 50; i++) {
    const slug = i === 0 ? desired : `${desired}-${i + 1}`;
    const current = await redis.get<string>(SLUG(slug));
    if (current === selfId) return slug; // already ours
    if (current == null) {
      // Claim it atomically; if we lost a race, loop to the next candidate.
      const claimed = await redis.set(SLUG(slug), selfId, { nx: true });
      if (claimed) return slug;
    }
  }
  const unique = `${desired}-${randomUUID().slice(0, 6)}`;
  await redis.set(SLUG(unique), selfId);
  return unique;
}

export async function listArticles(): Promise<Article[]> {
  if (!redis) return [];
  try {
    const ids = await redis.zrange<string[]>(INDEX, 0, -1, { rev: true });
    if (!ids.length) return [];
    const raw = await redis.mget<unknown[]>(...ids.map(KEY));
    return raw.filter(Boolean).map((x) => parse<Article>(x));
  } catch {
    return [];
  }
}

export async function listPublishedArticles(
  locale: Locale,
  now = Date.now(),
): Promise<Article[]> {
  const all = await listArticles();
  return all
    .filter((a) => effectivelyPublished(a, now) && translationFor(a, locale))
    .sort((x, y) => (y.publishedAt ?? y.createdAt) - (x.publishedAt ?? x.createdAt));
}

export async function getArticle(id: string): Promise<Article | null> {
  if (!redis) return null;
  const raw = await redis.get<unknown>(KEY(id));
  return raw ? parse<Article>(raw) : null;
}

export async function getArticleBySlug(slug: string): Promise<Article | null> {
  if (!redis) return null;
  const id = await redis.get<string>(SLUG(slug));
  return id ? getArticle(id) : null;
}

/** Create or update an article, recording a revision. Returns the saved one. */
export async function saveArticle(
  input: ArticleInput,
  editor: { email: string; name?: string },
): Promise<Article | null> {
  if (!redis) return null;
  const existing = input.id ? await getArticle(input.id) : null;
  if (input.id && (!existing || (input.expectedUpdatedAt !== undefined && input.expectedUpdatedAt !== existing.updatedAt))) return null;
  const now = Math.max(Date.now(), (existing?.updatedAt ?? 0) + 1);
  const id = existing?.id ?? input.id ?? randomUUID();

  const primaryTitle =
    input.translations[input.primaryLocale]?.title ??
    Object.values(input.translations)[0]?.title ??
    "";
  const desiredSlug = slugify(input.slug || primaryTitle, id);
  const slug = await reserveSlug(desiredSlug, id);

  const publishedAt =
    input.status === "published"
      ? existing?.publishedAt ?? now
      : input.status === "scheduled"
        ? input.scheduledFor
        : existing?.publishedAt;

  const revisions = existing?.revisions ?? [];
  const nextRev: ArticleRevision = {
    rev: (revisions.at(-1)?.rev ?? 0) + 1,
    ts: now,
    editorEmail: editor.email,
    status: input.status,
    translations: input.translations,
    image: input.image,
  };

  const article: Article = {
    id,
    slug,
    status: input.status,
    primaryLocale: input.primaryLocale,
    translations: input.translations,
    image: input.image,
    author: existing?.author ?? { email: editor.email, name: editor.name },
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    publishedAt,
    scheduledFor: input.status === "scheduled" ? input.scheduledFor : undefined,
    revisions: [...revisions, nextRev].slice(-50),
    legacy: existing?.legacy,
  };

  const saved = await redis.eval<string[], number>(SAVE_ARTICLE_ATOMIC,
    [KEY(id), SLUG(slug), INDEX, SLUG(existing?.slug ?? slug)],
    [existing && Number.isFinite(existing.updatedAt) ? String(existing.updatedAt) : "",
      id, JSON.stringify(article), String(article.createdAt), slug]);
  return saved === 1 ? article : null;
}

/** Restore a prior revision as a new current revision. */
export async function restoreRevision(
  id: string,
  rev: number,
  editor: { email: string; name?: string },
): Promise<Article | null> {
  const a = await getArticle(id);
  if (!a) return null;
  const target = a.revisions.find((r) => r.rev === rev);
  if (!target) return null;
  return saveArticle(
    {
      id,
      slug: a.slug,
      expectedUpdatedAt: a.updatedAt,
      status: target.status,
      primaryLocale: a.primaryLocale,
      translations: target.translations,
      image: target.image,
      scheduledFor: a.scheduledFor,
    },
    editor,
  );
}

export async function setStatus(
  id: string,
  status: ArticleStatus,
  editor: { email: string; name?: string },
): Promise<Article | null> {
  const a = await getArticle(id);
  if (!a) return null;
  return saveArticle(
    {
      id,
      slug: a.slug,
      expectedUpdatedAt: a.updatedAt,
      status,
      primaryLocale: a.primaryLocale,
      translations: a.translations,
      image: a.image,
      scheduledFor: a.scheduledFor,
    },
    editor,
  );
}

export async function deleteArticle(id: string): Promise<boolean> {
  if (!redis) return false;
  const a = await getArticle(id);
  if (!a) return false;
  await redis.del(KEY(id));
  await redis.del(SLUG(a.slug));
  await redis.zrem(INDEX, id);
  return true;
}

/** Idempotently import legacy shared-token items into the article store. */
export async function migrateLegacyNews(): Promise<{ migrated: number }> {
  if (!redis) return { migrated: 0 };
  let migrated = 0;
  try {
    const raw = await redis.lrange<unknown>("galaxie:news", 0, -1);
    for (const item of raw) {
      const legacy = parse<{
        id: string;
        title: string;
        body: string;
        image?: string;
        author?: string;
        ts: number;
      }>(item);
      if (!legacy?.id) continue;
      // Idempotent: skip anything already imported (by article key or
      // tombstone), so interrupted/repeated runs never duplicate or resurrect.
      if (await redis.get(KEY(legacy.id))) {
        await redis.sadd(MIGRATED_IDS, legacy.id);
        continue;
      }
      if ((await redis.sismember(MIGRATED_IDS, legacy.id)) === 1) continue;
      const article = legacyToArticle(legacy);
      const slug = await reserveSlug(article.slug, article.id);
      article.slug = slug;
      const inserted = await redis.eval(
        IMPORT_LEGACY_ATOMIC,
        [MIGRATED_IDS, KEY(article.id), INDEX],
        [article.id, JSON.stringify(article), String(article.createdAt)],
      );
      if (Number(inserted) === 1) migrated++;
    }
    await redis.set("news:migrated", "1");
  } catch {
    /* best-effort + idempotent: a later run completes any remainder */
  }
  return { migrated };
}

/** The set of legacy ids already imported (tombstones). */
export async function migratedLegacyIds(): Promise<Set<string>> {
  // Failure must never masquerade as "no tombstones": doing so can resurrect
  // legacy copies of deleted/unpublished migrated articles.
  if (!redis) throw new Error("newsroom storage unavailable");
  return new Set(await redis.smembers<string[]>(MIGRATED_IDS));
}

/** Run the legacy import once (guarded by a flag). */
export async function ensureMigrated(): Promise<void> {
  if (!redis) return;
  try {
    const done = await redis.get("news:migrated");
    if (!done) await migrateLegacyNews();
  } catch {
    /* ignore */
  }
}

// ---------------------------------------------------------------------------
// Audit log (per-publisher activity)
// ---------------------------------------------------------------------------

export type AuditEntry = {
  ts: number;
  actor: string;
  action: string;
  articleId?: string;
  detail?: string;
};

export async function logAudit(entry: AuditEntry): Promise<boolean> {
  if (!redis) {
    console.error("[audit] store unavailable, not recorded:", entry.action);
    return false;
  }
  try {
    await redis.lpush("news:audit", JSON.stringify(entry));
    await redis.ltrim("news:audit", 0, 499);
    return true;
  } catch (e) {
    // Observable: audit failures are surfaced to server logs, never swallowed.
    console.error("[audit] write failed:", entry.action, e);
    return false;
  }
}

export async function listAudit(limit = 100): Promise<AuditEntry[]> {
  if (!redis) return [];
  try {
    const raw = await redis.lrange<unknown>("news:audit", 0, limit - 1);
    return raw.map((x) => parse<AuditEntry>(x));
  } catch {
    return [];
  }
}

/**
 * Public news feed: published articles from the model, unioned with any legacy
 * shared-token items that are NOT yet migrated (tombstone-aware). Once an
 * article is migrated, the model alone governs its visibility — the legacy
 * fallback can never resurrect an unpublished or deleted article.
 */
export async function listPublicNews(
  locale: Locale,
  now = Date.now(),
): Promise<Article[]> {
  const model = await listPublishedArticles(locale, now);
  try {
    // Resolve tombstones BEFORE loading legacy articles. If Redis errors,
    // return only model-published entries, never an unsafe legacy fallback.
    const migrated = await migratedLegacyIds();
    const { listNews } = await import("./news");
    const legacy = (await listNews()).map(legacyToArticle);
    const publishableLegacy = legacy.filter((a) => translationFor(a, locale));
    return mergePublicNews(model, publishableLegacy, migrated);
  } catch (e) {
    console.error("[newsroom] legacy fallback suppressed; tombstones unavailable:", e);
    return model;
  }
}
