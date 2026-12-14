import "server-only";
import { cache } from "react";
import { Redis } from "@upstash/redis";
import { z } from "zod";
import type { PoolClient } from "pg";
import { audit, database, field, id, PlatformError, revision, transaction } from "./db";
import { approvedLink, base, inputs, kind, slugify, type Kind, type Payload } from "./catalog-model";
import { globalScope, hasCapability, type Actor, type Scope } from "./permissions";
import { emailAddress, redisConfig } from "./config";
import { checkWriter } from "./accounts";

export type Content = Scope & {
  id: string; kind: Kind; slug: string; state: string; revision: number; draft: Payload; updated_at: Date; published: Payload | null;
};
export type PublicRecord = { id: string; slug: string; agency_id: string | null; itinerary_id: string | null; data: Payload };
type Projection = Omit<PublicRecord,"data"> & { kind: Kind; published: Payload | null; scheduled: Payload | null; scheduled_at: string | Date | null };
const config = redisConfig();
const redis = config ? new Redis(config) : null;
const snapshotKey = "gv:public:projection:v1";
const scheduledTime = z.iso.datetime({ local:true });
export const catalogEnabled = () => process.env.GV_CONTENT_LIVE === "true";

export function dateTime(value: string) {
  if (!scheduledTime.safeParse(value.length === 16 ? value + ":00" : value).success || !Number.isFinite(Date.parse(value + (value.endsWith("Z") ? "" : "Z")))) throw new PlatformError("invalid");
  return new Date(value + (value.endsWith("Z") ? "" : "Z")).toISOString();
}

function readPayload(form: FormData, module: Kind): Payload {
  const data: Payload = {};
  for (const [key, , , type, required] of [...base,...inputs[module]]) {
    if (type === "check") {
      data[key] = form.get(key) === "on";
      continue;
    }
    const value = field(form, key, type === "long" || type === "lines" ? 8000 : 500, required);
    if (!value) continue;
    if (type === "lines") {
      const lines = value.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
      if (lines.length > 100 || lines.some((line) => line.length > 200)) throw new PlatformError("invalid");
      if (key === "departures" && lines.some((line) => !/^([01]\d|2[0-3]):[0-5]\d$/.test(line))) throw new PlatformError("invalid");
      data[key] = [...new Set(lines)];
    } else if (type === "number") {
      const n = Number(value);
      const limit = key === "lat" ? 90 : key === "lng" ? 180 : 100000;
      if (!Number.isFinite(n) || Math.abs(n) > limit || (n < 0 && !["lat","lng"].includes(key))) throw new PlatformError("invalid");
      data[key] = n;
    } else if (type === "date") data[key] = dateTime(value);
    else if (type === "link") {
      if (!approvedLink(value)) throw new PlatformError("invalid");
      data[key] = value;
    } else {
      if (type === "agency" || type === "media") id(value);
      data[key] = value;
    }
  }
  if (data.starts && data.ends && String(data.starts) >= String(data.ends)) throw new PlatformError("invalid");
  if (module === "notices" && (!["info","warning","urgent"].includes(String(data.severity)) || !data.ends)) throw new PlatformError("invalid");
  if (module === "agencies" && (("lat" in data) !== ("lng" in data))) throw new PlatformError("invalid");
  if (module === "agencies") {
    const numbers = [data.corporatePhone,data.whatsapp,...(Array.isArray(data.phones)?data.phones:[]),...(Array.isArray(data.courier)?data.courier:[])].filter(Boolean);
    if (numbers.some((number)=>!/^\+?[\d ().-]{6,24}$/.test(String(number))) ||
        (data.email&&!emailAddress.test(String(data.email)))) throw new PlatformError("invalid");
  }
  if (data.formerPath && (!approvedLink(String(data.formerPath)) || !/^\/(fr|en)\/[a-z0-9/_-]+$/.test(String(data.formerPath)) || !/^\/(fr|en)\/[a-z0-9/_-]+$/.test(String(data.link)))) throw new PlatformError("invalid");
  return data;
}

async function references(db: PoolClient, data: Payload, scope: Scope) {
  for (const key of ["originAgency","destinationAgency","referenceAgency"]) {
    if (!data[key]) continue;
    await assertScope(db, { agency_id: String(data[key]), itinerary_id: null });
  }
  const images = [data.cover, data.image, ...(Array.isArray(data.images) ? data.images : [])].filter(Boolean).map(id);
  if (images.length) {
    const result = await db.query("SELECT id FROM gv.media WHERE id = ANY($1::uuid[]) AND archived_at IS NULL AND (agency_id IS NULL OR agency_id = $2) FOR SHARE", [images, scope.agency_id]);
    if (result.rowCount !== new Set(images).size) throw new PlatformError("invalid");
  }
}

export async function assertScope(db: PoolClient, scope: Scope) {
  for (const [module, key] of [["agencies",scope.agency_id],["itineraries",scope.itinerary_id]]) {
    if (key && !(await db.query("SELECT 1 FROM gv.content WHERE kind=$1 AND id=$2 AND state <> 'archived'", [module,id(key)])).rowCount) throw new PlatformError("invalid");
  }
}

export function scopeFrom(form: FormData): Scope {
  return { agency_id: field(form,"agency",36) || null, itinerary_id: field(form,"itinerary",36) || null };
}

function access(actor: Actor, scope: Scope) {
  return (["read","edit","review","publish"] as const).some((permission) => hasCapability(actor, permission, scope));
}

function accessSql(actor: Actor, permissions: readonly ("read" | "edit" | "review" | "publish")[] = ["read","edit","review","publish"]) {
  const grants = actor.assignments.filter((grant) => permissions.some((permission) => hasCapability({ ...actor, assignments:[grant] },permission,grant)));
  return JSON.stringify(grants.map(({agency_id,itinerary_id}) => ({agency_id,itinerary_id})));
}

export async function listContent(actor: Actor, module: Kind | null, page: number, query: string, filter: string) {
  return (await database().query<Content>(`
    SELECT c.* FROM gv.content c WHERE ($1::text IS NULL OR kind=$1)
    AND ($2='' OR strpos(lower(slug||' '||coalesce(draft->>'frTitle','')||' '||coalesce(draft->>'enTitle','')), lower($2))>0)
    AND ($3='' OR state=$3) AND EXISTS (
      SELECT 1 FROM jsonb_to_recordset($4::jsonb) AS g(agency_id uuid,itinerary_id uuid)
      WHERE (g.agency_id IS NULL OR g.agency_id=c.agency_id OR (c.kind='agencies' AND g.agency_id=c.id))
      AND (g.itinerary_id IS NULL OR g.itinerary_id=c.itinerary_id OR (c.kind='itineraries' AND g.itinerary_id=c.id)))
    ORDER BY updated_at DESC,id LIMIT 21 OFFSET $5`, [module,query,filter,accessSql(actor),(page-1)*20])).rows;
}

export async function lookupOptions(actor: Actor) {
  const result = await database().query<Pick<Content,"id"|"kind"|"slug"|"draft"|"agency_id"|"itinerary_id">>(`
    SELECT id,kind,slug,CASE WHEN published IS NOT NULL OR scheduled_at<=now()
      THEN CASE WHEN scheduled_at<=now() THEN scheduled ELSE published END ELSE draft END AS draft,agency_id,itinerary_id FROM gv.content
    WHERE kind IN ('agencies','itineraries') AND state<>'archived'
    AND (published IS NOT NULL OR scheduled_at<=now() OR EXISTS (
      SELECT 1 FROM jsonb_to_recordset($1::jsonb) AS g(agency_id uuid,itinerary_id uuid)
      WHERE (g.agency_id IS NULL OR g.agency_id=content.agency_id OR (kind='agencies' AND g.agency_id=id))
      AND (g.itinerary_id IS NULL OR g.itinerary_id=content.itinerary_id OR (kind='itineraries' AND g.itinerary_id=id))))
    ORDER BY kind,slug LIMIT 1000`,[accessSql(actor)]);
  return result.rows.filter((row) => access(actor, recordScope(row)) || row.kind === "agencies" || row.kind === "itineraries");
}

export function recordScope(row: Pick<Content,"id"|"kind"|"agency_id"|"itinerary_id">): Scope {
  return { agency_id: row.kind === "agencies" ? row.id : row.agency_id,
    itinerary_id: row.kind === "itineraries" ? row.id : row.itinerary_id };
}

export async function getContent(actor: Actor, record: string) {
  const value = (await database().query<Content>("SELECT * FROM gv.content WHERE id=$1", [id(record)])).rows[0];
  if (!value || !access(actor, recordScope(value))) throw new PlatformError("missing");
  const history = (await database().query<{revision:number;state:string;data:Payload;happened_at:Date}>(
    "SELECT revision,state,data,happened_at FROM gv.content_revision WHERE content_id=$1 ORDER BY revision DESC LIMIT 25",[record])).rows;
  return { value, history };
}

async function dropSnapshot() {
  if (redis) await redis.del(snapshotKey);
}

export async function changeContent(actor: Actor, operation: string, module: Kind, form: FormData) {
  const record = field(form,"id",36);
  if (!kind(module) || !["save","review","approve","publish","schedule","unpublish","archive","restore"].includes(operation)) throw new PlatformError("invalid");
  const result = await transaction(async (db) => {
    await checkWriter(db,actor);
    // Serializes public withdrawals and cache refills.
    await db.query("SELECT pg_advisory_xact_lock(3967104)");
    const old = record ? (await db.query<Content>("SELECT * FROM gv.content WHERE id=$1 FOR UPDATE", [id(record)])).rows[0] : null;
    if (record && (!old || old.kind !== module)) throw new PlatformError("missing");
    if (old && old.revision !== revision(form)) throw new PlatformError("conflict");
    const scope = old ? recordScope(old) : scopeFrom(form);
    await assertScope(db, old ? {agency_id:old.agency_id,itinerary_id:old.itinerary_id} : scope);
    const right = operation === "approve" ? "review" : ["publish","schedule","unpublish","archive"].includes(operation) ? "publish" : "edit";
    if (!hasCapability(actor,right,scope)) throw new PlatformError("denied");
    // A route connecting multiple agencies remains under global publication authority.
    const linked = (data: Payload) => data.originAgency && data.destinationAgency && data.originAgency !== data.destinationAgency;
    if (!old && operation !== "save") throw new PlatformError("missing");
    if (!old && module === "agencies" && !hasCapability(actor,"edit",globalScope)) throw new PlatformError("denied");
    const payload = operation === "save" ? readPayload(form,module) : old!.draft;
    const restored = operation === "restore" ? (await db.query<{data:Payload}>(
      "SELECT data FROM gv.content_revision WHERE content_id=$1 AND revision=$2",[old!.id,Number(field(form,"restore",9,true))])).rows[0]?.data : undefined;
    if (operation === "restore" && !restored) throw new PlatformError("missing");
    const effective = restored ?? payload;
    if (module==="itineraries" && old?.draft.code && !effective.code) effective.code=old.draft.code;
    if (module === "itineraries" && (linked(effective) || (old && linked(old.draft))) && !hasCapability(actor,right,globalScope)) throw new PlatformError("denied");
    if (["save","restore","publish","schedule"].includes(operation)) await references(db,effective,scope);
    const prior = old?.state ?? "draft";
    const next = operation === "save" || operation === "restore" ? "draft" :
      operation === "approve" && prior === "review" ? "approved" : operation === "review" && prior === "draft" ? "review" :
      ["publish","schedule","archive","unpublish"].includes(operation) ? ({publish:"published",schedule:"scheduled",archive:"archived",unpublish:"unpublished"} as Record<string,string>)[operation] : null;
    if (!next || (prior === "archived" && operation !== "restore")) throw new PlatformError("invalid");
    if (["publish","schedule"].includes(operation)) {
      const policy = (await db.query<{value:boolean}>("SELECT value FROM gv.settings WHERE key=$1",[`review:${module}`])).rows[0]?.value;
      const requiresReview = policy ?? (["pages","legal","navigation"].includes(module) || (module==="notices" && effective.severity==="urgent"));
      if (requiresReview && prior !== "approved") throw new PlatformError("denied");
    }
    const schedule = operation === "schedule" ? dateTime(field(form,"scheduled",30,true)) : null;
    if (schedule && Date.parse(schedule)<=Date.now()) throw new PlatformError("invalid");

    if (!old) {
      const slug = slugify(field(form,"slug",100) || String(effective.enTitle));
      if (!slug) throw new PlatformError("invalid");
      const row = await db.query<{id:string}>("INSERT INTO gv.content(kind,slug,agency_id,itinerary_id,state,draft) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id", [module,slug,scope.agency_id,scope.itinerary_id,next,effective]);
      if (!row.rowCount) throw new PlatformError("conflict");
      await db.query("INSERT INTO gv.content_revision(content_id,revision,actor,state,data) VALUES ($1,1,$2,$3,$4)", [row.rows[0].id,actor.id,next,effective]);
      await audit(db,actor.id,`content-${operation}`,row.rows[0].id,scope);
      return row.rows[0].id;
    }
    if (["publish","schedule","archive","unpublish"].includes(operation)) await dropSnapshot();
    await db.query(`UPDATE gv.content SET revision=revision+1,state=$2,draft=$3,updated_at=clock_timestamp(),
      published=CASE WHEN $4='publish' THEN $3 WHEN $4 IN ('unpublish','archive') THEN NULL WHEN scheduled_at<=now() THEN scheduled ELSE published END,
      scheduled=CASE WHEN $4='schedule' THEN $3 WHEN $4 IN ('publish','unpublish','archive') OR scheduled_at<=now() THEN NULL ELSE scheduled END,
      scheduled_at=CASE WHEN $4='schedule' THEN $5 WHEN $4 IN ('publish','unpublish','archive') OR scheduled_at<=now() THEN NULL ELSE scheduled_at END
      WHERE id=$1`, [old.id,next,effective,operation,schedule]);
    await db.query("INSERT INTO gv.content_revision(content_id,revision,actor,state,data) VALUES ($1,$2,$3,$4,$5)", [old.id,old.revision+1,actor.id,next,effective]);
    await audit(db,actor.id,`content-${operation}`,old.id,scope);
    return old.id;
  });
  return result;
}

export async function setReviewPolicy(actor: Actor, module: Kind, required: boolean) {
  if (!actor.fresh) throw new PlatformError("reauthenticate");
  if (!hasCapability(actor,"infrastructure",globalScope)) throw new PlatformError("denied");
  await transaction(async (db) => {
    await checkWriter(db,actor);
    await db.query("INSERT INTO gv.settings(key,value) VALUES ($1,$2) ON CONFLICT (key) DO UPDATE SET value=EXCLUDED.value",[`review:${module}`,JSON.stringify(required)]);
    await audit(db,actor.id,"review-policy-changed",null);
  });
}

const projection = cache(async (): Promise<Projection[]> => {
  if (!catalogEnabled()) return [];
  try {
    return await transaction(async (db) => {
      await db.query("SELECT pg_advisory_xact_lock_shared(3967104)");
      const rows = (await db.query<Projection>("SELECT id, kind, slug, agency_id, itinerary_id, published, scheduled, scheduled_at FROM gv.content WHERE published IS NOT NULL OR scheduled IS NOT NULL")).rows;
      if (redis) await redis.set(snapshotKey,rows,{ex:3600}).catch(() => undefined);
      return rows;
    });
  } catch {
    return redis ? await redis.get<Projection[]>(snapshotKey).catch(() => null) ?? [] : [];
  }
});

function visible(row:Projection,now:number) {
    const data = row.scheduled_at && Date.parse(String(row.scheduled_at))<=now ? row.scheduled : row.published;
    if (!data || (data.starts && Date.parse(String(data.starts))>now) || (data.ends && Date.parse(String(data.ends))<=now)) return null;
    return data;
}

export async function publicAssetReferenced(identifier:string) {
  const now=Date.now();
  return (await projection()).some((row)=>{
    const data=visible(row,now);
    return !!data&&(data.cover===identifier||data.image===identifier||Array.isArray(data.images)&&data.images.includes(identifier));
  });
}

export async function publicRecords(module: Kind): Promise<PublicRecord[]> {
  const now = Date.now();
  return (await projection()).flatMap((row) => {
    if (row.kind !== module) return [];
    const data = visible(row,now);
    if (!data) return [];
    return [{id:row.id,slug:row.slug,agency_id:row.agency_id,itinerary_id:row.itinerary_id,data}];
  }).sort((a,b) => Number(a.data.order ?? 0)-Number(b.data.order ?? 0) || a.slug.localeCompare(b.slug));
}
