import "server-only";
import sharp from "sharp";
import { createHash } from "node:crypto";
import { audit, database, id, PlatformError, transaction } from "./db";
import { assertScope, publicAssetReferenced } from "./catalog";
import { hasCapability, type Actor } from "./permissions";
import { checkWriter } from "./accounts";

type Media = { id:string; agency_id:string|null; url:string; thumb_url:string; width:number|null; height:number|null; archived_at:Date|null };
export async function listMedia(actor: Actor, page = 1) {
  const grants = actor.assignments.filter((grant) => hasCapability({...actor,assignments:[grant]},"media",grant) && !grant.itinerary_id);
  if (!grants.length) return [];
  return (await database().query<Media>(`SELECT id,agency_id,url,thumb_url,width,height,archived_at FROM gv.media
    WHERE EXISTS (SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid) WHERE g.agency_id IS NULL OR g.agency_id=media.agency_id)
    ORDER BY created_at DESC,id LIMIT 21 OFFSET $2`,[JSON.stringify(grants),(page-1)*20])).rows;
}

export async function mediaOptions(actor: Actor) {
  const grants = actor.assignments.filter((grant) => (["read","edit","media"] as const).some((permission) => hasCapability({...actor,assignments:[grant]},permission,grant)));
  if (!grants.length) return [];
  return (await database().query<Media>(`SELECT id,agency_id,url,thumb_url,width,height,archived_at FROM gv.media
    WHERE archived_at IS NULL AND (agency_id IS NULL OR EXISTS (SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid)
      WHERE g.agency_id IS NULL OR g.agency_id=media.agency_id)) ORDER BY created_at DESC,id LIMIT 250`,[JSON.stringify(grants)])).rows;
}

export async function uploadMedia(actor: Actor, agency: string|null, files: File[]) {
  const scope = {agency_id:agency,itinerary_id:null};
  if (!actor.id || !hasCapability(actor,"media",scope)) throw new PlatformError("denied");
  if (!files.length || files.length>10 || files.reduce((sum,file)=>sum+file.size,0)>3_500_000) throw new PlatformError("invalid");
  const images: {large:{data:Buffer;info:{width:number;height:number}};thumb:Buffer;hash:string}[] = [];
  for (const file of files) {
    if (!file.size || !["image/jpeg","image/png","image/webp"].includes(file.type)) throw new PlatformError("invalid");
    const image = sharp(Buffer.from(await file.arrayBuffer()),{limitInputPixels:24_000_000,failOn:"warning"});
    const info = await image.metadata().catch(() => null);
    if (!info || !["jpeg","png","webp"].includes(info.format) || info.pages && info.pages>1) throw new PlatformError("invalid");
    const [large, thumb] = await Promise.all([
      image.clone().rotate().resize({width:1600,height:1600,fit:"inside",withoutEnlargement:true}).webp({quality:83}).toBuffer({resolveWithObject:true}),
      image.clone().rotate().resize({width:480,height:480,fit:"inside",withoutEnlargement:true}).webp({quality:78}).toBuffer(),
    ]);
    images.push({large,thumb,hash:createHash("sha256").update(large.data).digest("hex")});
  }
  return await transaction(async (db) => {
    await checkWriter(db,actor);
    await assertScope(db,scope);
    let count=0;
    for (const {large,thumb,hash} of images) {
      const row = await db.query<{id:string}>(`INSERT INTO gv.media(agency_id,sha256,url,thumb_url,width,height,image_bytes,thumb_bytes)
        VALUES ($1,$2,'','',$3,$4,$5,$6) ON CONFLICT DO NOTHING RETURNING id`,[agency,hash,large.info.width,large.info.height,large.data,thumb]);
      if (row.rowCount) {
        const identifier=row.rows[0].id;
        await db.query("UPDATE gv.media SET url=$2,thumb_url=$3 WHERE id=$1",[identifier,`/api/platform/media/${identifier}`,`/api/platform/media/${identifier}?size=thumb`]);
        await audit(db,actor.id,"media-uploaded",identifier,scope);
        count++;
      }
    }
    return count;
  });
}

export async function changeMedia(actor: Actor, identifier: string, restore: boolean) {
  await transaction(async (db) => {
    await checkWriter(db,actor);
    await db.query("SELECT pg_advisory_xact_lock(3967104)");
    const media = (await db.query<Media>("SELECT id,agency_id,archived_at FROM gv.media WHERE id=$1 FOR UPDATE",[id(identifier)])).rows[0];
    if (!media || !hasCapability(actor,"media",{agency_id:media.agency_id,itinerary_id:null})) throw new PlatformError("missing");
    if (!restore && (await db.query(`SELECT 1 FROM gv.content c, LATERAL (VALUES(c.draft),(c.published),(c.scheduled)) x(j)
      WHERE c.state<>'archived' AND (j->>'image'=$1 OR j->>'cover'=$1 OR j->'images' ? $1) LIMIT 1`,[identifier])).rowCount) throw new PlatformError("conflict");
    await db.query("UPDATE gv.media SET archived_at=CASE WHEN $2 THEN NULL ELSE now() END WHERE id=$1",[identifier,restore]);
    await audit(db,actor.id,restore?"media-restored":"media-archived",identifier,{agency_id:media.agency_id});
  });
}
export async function publishedMedia(ids: string[]) {
  if (!ids.length) return [];
  return (await database().query<Media>("SELECT id,url,thumb_url,width,height FROM gv.media WHERE id=ANY($1::uuid[]) AND archived_at IS NULL",[ids])).rows;
}

export async function loadMedia(identifier: string, thumb: boolean, actor?: Actor|null) {
  const row = (await database().query<Media & {bytes:Buffer|null}>(
    "SELECT id,agency_id,url,archived_at,CASE WHEN $2 THEN thumb_bytes ELSE image_bytes END bytes FROM gv.media WHERE id=$1",
    [id(identifier),thumb])).rows[0];
  if (!row?.bytes || row.archived_at) throw new PlatformError("missing");
  if (actor) {
    if (!hasCapability(actor,"media",{agency_id:row.agency_id,itinerary_id:null})) throw new PlatformError("missing");
  } else {
    if (!await publicAssetReferenced(identifier)) throw new PlatformError("missing");
  }
  return row.bytes;
}
