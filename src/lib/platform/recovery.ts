import "server-only";
import { createHash } from "node:crypto";
import sharp from "sharp";
import { z } from "zod";
import { audit, database, field, id, PlatformError, revision, transaction } from "./db";
import { assertScope, scopeFrom } from "./catalog";
import { recoveryReady } from "./config";
import { checkWriter } from "./accounts";
import { hasCapability, type Actor, type Scope } from "./permissions";
import { digest, protect, publicField, receipt, reference, reveal, seal, unseal } from "./private";

export const categories = {
  nationalId:["Carte nationale d’identité","National identity card"], passport:["Passeport","Passport"],
  licence:["Permis de conduire","Driving licence"], student:["Carte d’étudiant","Student card"],
  document:["Autre document","Other document"], property:["Objet personnel","Personal property"],
} as const;
type Category = keyof typeof categories;
type Recovery = Scope & {id:string;reference:string;category:Category;custody:string;verified:boolean;found_on:string;responsible:string|null;pending_agency_id:string|null;revision:number;private_payload:Buffer|null;legal_hold:boolean};
type Claim = Scope & {id:string;reference:string;item_id:string|null;category:Category;state:string;assigned_to:string|null;revision:number;private_payload:Buffer|null;legal_hold:boolean};
type Notes = Record<string,string>;
const choose = (category: string) => {
  if (!Object.hasOwn(categories,category)) throw new PlatformError("invalid");
  return category as Category;
};

function lookup(category: Category, identifier: string) {
  const normalized = identifier.normalize("NFKC").toUpperCase().replace(/[^\p{L}\p{N}]/gu,"");
  return normalized.length >= 5 ? digest("recovery:" + category,normalized) : null;
}
function requireRecovery() {
  if (!recoveryReady()) throw new PlatformError("unavailable");
}
const recoveryAccess = (actor: Actor, item: Scope) => hasCapability(actor,"recovery",item);

export async function recoveryLists(actor: Actor, page: number, query: string) {
  requireRecovery();
  const grants = actor.assignments.filter((grant) => recoveryAccess({...actor,assignments:[grant]},grant));
  if (!grants.length) throw new PlatformError("denied");
  const filter = JSON.stringify(grants);
  const values = [filter,query,(page-1)*20];
  const [items,claims] = await Promise.all([
    database().query<Omit<Recovery,"private_payload">>(`SELECT id, reference, category, custody, verified, found_on::text, agency_id, itinerary_id,responsible,pending_agency_id,revision
      FROM gv.recovery r WHERE ($2='' OR r.reference=upper($2) OR r.category=$2) AND EXISTS (
      SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid,itinerary_id uuid)
      WHERE (g.agency_id IS NULL OR g.agency_id=r.agency_id OR g.agency_id=r.pending_agency_id) AND (g.itinerary_id IS NULL OR g.itinerary_id=r.itinerary_id))
      ORDER BY updated_at DESC LIMIT 21 OFFSET $3`,values),
    database().query<Omit<Claim,"private_payload">>(`SELECT id,reference,category,state,item_id,agency_id,itinerary_id,assigned_to,revision
      FROM gv.claim c WHERE ($2='' OR c.reference=upper($2) OR c.category=$2) AND EXISTS (
      SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid,itinerary_id uuid)
      WHERE (g.agency_id IS NULL OR g.agency_id=c.agency_id) AND (g.itinerary_id IS NULL OR g.itinerary_id=c.itinerary_id))
      ORDER BY created_at DESC LIMIT 21 OFFSET $3`,values),
  ]);
  return {items:items.rows, claims:claims.rows};
}

export async function recoveryDetails(actor: Actor, record: string, type: "item" | "claim") {
  requireRecovery();
  return transaction(async (db) => {
    const item = type === "item" ? (await db.query<Recovery>("SELECT *,found_on::text FROM gv.recovery WHERE id=$1", [id(record)])).rows[0] :
      (await db.query<Claim>("SELECT * FROM gv.claim WHERE id=$1", [id(record)])).rows[0];
    if (!item || !recoveryAccess(actor,item)) throw new PlatformError("missing");
    await audit(db,actor.id,`recovery-view-${type}`,item.id,item);
    const evidence = type === "item" ? (await db.query<{id:string}>("SELECT id FROM gv.private_evidence WHERE item_id=$1 ORDER BY created_at", [item.id])).rows : [];
    const messages = type === "claim" ? (await db.query<{id:string;private_payload:Buffer;created_at:Date}>(
      "SELECT id,private_payload,created_at FROM gv.correspondence WHERE claim_id=$1 ORDER BY created_at", [item.id])).rows
      .map((message) => ({date:message.created_at, text:unseal<string>(message.private_payload,"claim-message:"+item.id)})) : [];
    const {private_payload, ...safe} = item;
    return {record:safe, notes:unseal<Notes>(private_payload,type+":"+item.id), evidence, messages};
  });
}

export async function changeRecovery(actor: Actor, operation: string, form: FormData) {
  requireRecovery();
  if (!actor.id) throw new PlatformError("denied");
  const actorId = actor.id;
  return transaction(async (db) => {
    await checkWriter(db,actor);
    const record = field(form,"id",36);
    const item = record ? (await db.query<Recovery>("SELECT *,found_on::text FROM gv.recovery WHERE id=$1 FOR UPDATE", [id(record)])).rows[0] : null;
    if (record && !item) throw new PlatformError("missing");
    const scope = item ?? scopeFrom(form);
    const receiving = operation === "receive" && item?.pending_agency_id ? {...item,agency_id:item.pending_agency_id} : null;
    if (!recoveryAccess(actor,receiving ?? scope)) throw new PlatformError("denied");
    if (item && item.revision !== revision(form)) throw new PlatformError("conflict");
    if (operation === "register" || operation === "correct") {
      if ((operation === "register" && item) || (operation === "correct" && (!item || item.custody!=="held"))) throw new PlatformError("invalid");
      const category = choose(field(form,"category",40,true));
      const found = field(form,"found",10,true);
      if (!z.iso.date().safeParse(found).success || found > new Date().toISOString().slice(0,10)) throw new PlatformError("invalid");
      const notes = {location:field(form,"location",200,true),holder:field(form,"holder",160),journey:field(form,"journey",100),notes:field(form,"notes",2200)};
      const match = lookup(category,field(form,"identifier",80));
      if (!scope.agency_id) throw new PlatformError("invalid");
      await assertScope(db,scope);
      const itemRef = item?.reference ?? reference("GVF");
      const row = item ? {id:item.id} : (await db.query<{id:string}>(`INSERT INTO gv.recovery(reference,category,agency_id,itinerary_id,responsible,found_on)
        VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`,[itemRef,category,scope.agency_id,scope.itinerary_id,actorId,found])).rows[0];
      await db.query(`UPDATE gv.recovery SET category=$2,found_on=$3,private_payload=$4,exact_lookup=coalesce($5,exact_lookup),verified=false,
        revision=revision+$6,updated_at=clock_timestamp() WHERE id=$1`,[row.id,category,found,seal(notes,"item:"+row.id),match,item ? 1:0]);
      const duplicate = match && (await db.query("SELECT 1 FROM gv.recovery WHERE id<>$1 AND category=$2 AND exact_lookup=$3 AND agency_id=$4 LIMIT 1",[row.id,category,match,scope.agency_id])).rowCount;
      await audit(db,actorId,duplicate ? "recovery-suspected-duplicate" : "recovery-"+operation,row.id,scope);
      return {id:row.id,duplicate:!!duplicate};
    }
    if (!item) throw new PlatformError("missing");
    if (operation === "verify" && item.custody==="held") {
      await db.query("UPDATE gv.recovery SET verified=true WHERE id=$1",[item.id]);
    } else if (operation === "transfer" && item.custody==="held") {
      const target = id(field(form,"destination",36,true));
      await assertScope(db,{agency_id:target,itinerary_id:item.itinerary_id});
      if (target===item.agency_id || (await db.query("SELECT 1 FROM gv.claim WHERE item_id=$1 AND state='verified'",[item.id])).rowCount) throw new PlatformError("invalid");
      await db.query("UPDATE gv.recovery SET custody='transfer-pending',pending_agency_id=$2 WHERE id=$1",[item.id,target]);
    } else if (operation === "receive" && item.custody==="transfer-pending" && receiving) {
      await db.query("UPDATE gv.recovery SET custody='held',agency_id=pending_agency_id,pending_agency_id=NULL,responsible=$2 WHERE id=$1",[item.id,actorId]);
      await db.query("UPDATE gv.claim SET agency_id=$2,assigned_to=NULL,revision=revision+1 WHERE item_id=$1 AND state IN ('pending','review')",[item.id,receiving.agency_id]);
    } else if (operation === "return" && item.custody==="held" && item.verified && field(form,"confirm",8)==="on") {
      const result = await db.query("UPDATE gv.claim SET state='returned',revision=revision+1 WHERE item_id=$1 AND state='verified'",[item.id]);
      if (!result.rowCount) throw new PlatformError("invalid");
      await db.query("UPDATE gv.recovery SET custody='returned' WHERE id=$1",[item.id]);
    } else if (operation === "close" && item.custody==="returned") {
      await db.query("UPDATE gv.recovery SET custody='closed' WHERE id=$1",[item.id]);
    } else if ((operation==="hold"||operation==="release-hold")&&item.custody!=="disposed") {
      if (!actor.fresh||!hasCapability(actor,"discover",item)) throw new PlatformError("denied");
      await db.query("UPDATE gv.recovery SET legal_hold=$2 WHERE id=$1",[item.id,operation==="hold"]);
    } else if (operation === "dispose" && ["held","closed"].includes(item.custody)) {
      const days = Number(process.env.GV_RECOVERY_RETENTION_DAYS);
      if (!actor.fresh || !Number.isSafeInteger(days) || days<1 || days>3650 || field(form,"confirm",8)!=="on") throw new PlatformError("denied");
      if (item.legal_hold) throw new PlatformError("conflict");
      if ((await db.query("SELECT 1 FROM gv.claim WHERE item_id=$1 AND (legal_hold OR state IN ('pending','review','verified'))",[item.id])).rowCount) throw new PlatformError("conflict");
      const row = await db.query("UPDATE gv.recovery SET custody='disposed',private_payload=NULL,exact_lookup=NULL WHERE id=$1 AND found_on + $2::int <= current_date RETURNING id",[item.id,days]);
      if (!row.rowCount) throw new PlatformError("invalid");
      await db.query("DELETE FROM gv.private_evidence WHERE item_id=$1",[item.id]);
      await db.query("DELETE FROM gv.correspondence WHERE claim_id IN (SELECT id FROM gv.claim WHERE item_id=$1)",[item.id]);
      await db.query("UPDATE gv.claim SET private_payload=NULL,revision=revision+1 WHERE item_id=$1",[item.id]);
    } else throw new PlatformError("invalid");
    await db.query("UPDATE gv.recovery SET revision=revision+1,updated_at=clock_timestamp() WHERE id=$1",[item.id]);
    await audit(db,actorId,"recovery-"+operation,item.id,receiving ?? item);
    return {id:item.id,duplicate:false};
  });
}

export async function staffExactLookup(actor:Actor,form:FormData) {
  requireRecovery();
  if (!actor.id||!hasCapability(actor,"discover",{agency_id:null,itinerary_id:null})) throw new PlatformError("denied");
  const reason=field(form,"reason",20,true);
  if (!["claim","custody","privacy"].includes(reason)) throw new PlatformError("invalid");
  const category=choose(field(form,"category",40,true));
  const match=lookup(category,field(form,"identifier",80,true));
  if (!match) throw new PlatformError("invalid");
  return transaction(async(db)=>{
    await checkWriter(db,actor);
    const result=await db.query<{id:string;agency_id:string;itinerary_id:string|null}>(`
      SELECT id,agency_id,itinerary_id FROM gv.recovery WHERE category=$1 AND exact_lookup=$2
      AND custody<>'disposed' LIMIT 2`,[category,match]);
    const record=result.rows.length===1?result.rows[0]:null;
    await audit(db,actor.id,`recovery-exact-search-${reason}`,record?.id??null,record??undefined);
    return record?.id??null;
  });
}

export async function submitClaim(values: Record<string,unknown>) {
  requireRecovery();
  const category = choose(publicField(values.category,40,true));
  const applicant = publicField(values.applicant,150,true);
  const contact = publicField(values.contact,200,true);
  const identifier = publicField(values.identifier,80);
  const description = publicField(values.description,900);
  const referenceHint = publicField(values.reference,32).toUpperCase();
  const route = publicField(values.itinerary,36);
  const token = id(values.requestId);
  if (values.consent !== true || (!identifier && !referenceHint && !description)) throw new PlatformError("invalid");
  const scope = {agency_id:null,itinerary_id:route ? id(route) : null};
  const exact = lookup(category,identifier);
  return transaction(async (db) => {
    const ref = reference("GVR");
    const prior = await receipt(db,"claim",token,{category,applicant,contact,identifier,description,referenceHint,route},ref);
    if (prior) return prior;
    if (route && !(await db.query("SELECT 1 FROM gv.content WHERE id=$1 AND kind='itineraries' AND (published IS NOT NULL OR scheduled_at<=now())",[route])).rowCount) throw new PlatformError("invalid");
    // The equality result stays internal. A reference alone never proves ownership.
    const hit = exact ? (await db.query<Scope & {id:string}>(`SELECT id,agency_id,itinerary_id FROM gv.recovery WHERE category=$1 AND exact_lookup=$2
      AND custody='held' AND verified AND ($3='' OR reference=$3) AND ($4::uuid IS NULL OR itinerary_id=$4) LIMIT 2`,[category,exact,referenceHint,scope.itinerary_id])).rows : [];
    const item = hit.length===1 ? hit[0] : null;
    const row = (await db.query<{id:string}>(`INSERT INTO gv.claim(reference,item_id,agency_id,itinerary_id,category) VALUES ($1,$2,$3,$4,$5) RETURNING id`,
      [ref,item?.id ?? null,item?.agency_id ?? null,item?.itinerary_id ?? scope.itinerary_id,category])).rows[0];
    await db.query("UPDATE gv.claim SET private_payload=$2 WHERE id=$1",[row.id,seal({applicant,contact,description,referenceHint},"claim:"+row.id)]);
    await audit(db,null,"recovery-claim-received",row.id,item ?? scope);
    return ref;
  });
}

export async function changeClaim(actor: Actor, operation: string, form: FormData) {
  requireRecovery();
  if (!actor.id) throw new PlatformError("denied");
  const actorId = actor.id;
  const claimId = id(field(form,"id",36,true));
  return transaction(async (db) => {
    await checkWriter(db,actor);
    const claim = (await db.query<Claim>("SELECT * FROM gv.claim WHERE id=$1 FOR UPDATE",[claimId])).rows[0];
    if (!claim || !recoveryAccess(actor,claim)) throw new PlatformError("missing");
    if (claim.revision!==revision(form)) throw new PlatformError("conflict");
    if (operation==="hold" || operation==="release-hold") {
      if (!actor.fresh || claim.item_id || !claim.private_payload || !hasCapability(actor,"discover",claim)) throw new PlatformError("denied");
      await db.query("UPDATE gv.claim SET legal_hold=$2,revision=revision+1 WHERE id=$1",[claimId,operation==="hold"]);
      await audit(db,actorId,"claim-"+operation,claimId,claim);
      return;
    }
    if (!["pending","review","verified"].includes(claim.state)) throw new PlatformError("invalid");
    if (operation==="assign") {
      if (claim.state==="verified") throw new PlatformError("invalid");
      await db.query("UPDATE gv.claim SET assigned_to=$2,state='review' WHERE id=$1",[claimId,actorId]);
      if (process.env.GV_NOTIFY_APPROVED==="true") await db.query("INSERT INTO gv.notification(event,subject,recipient_account) VALUES ('claim-assigned',$1,$2) ON CONFLICT DO NOTHING",[claimId,actorId]);
    } else if (operation==="reply") {
      const note=field(form,"message",2000,true);
      await db.query("INSERT INTO gv.correspondence(kind,claim_id,actor,private_payload) VALUES ('claim',$1,$2,$3)",[claimId,actorId,seal(note,"claim-message:"+claimId)]);
    } else if (operation==="reject") {
      if (claim.state==="verified") throw new PlatformError("invalid");
      await db.query("UPDATE gv.claim SET state='rejected',closed_at=clock_timestamp() WHERE id=$1",[claimId]);
    } else if (operation==="verify") {
      if (claim.state==="verified" || field(form,"confirm",8)!=="on") throw new PlatformError("invalid");
      if (claim.legal_hold) throw new PlatformError("conflict");
      const itemId = claim.item_id ?? id(field(form,"item",36,true));
      const item = (await db.query<Recovery>("SELECT * FROM gv.recovery WHERE id=$1 FOR UPDATE",[itemId])).rows[0];
      if (!item || item.category!==claim.category || !item.verified || item.custody!=="held" || !recoveryAccess(actor,item)) throw new PlatformError("denied");
      if ((await db.query("SELECT 1 FROM gv.claim WHERE item_id=$1 AND state IN ('verified','returned') AND id<>$2",[itemId,claimId])).rowCount) throw new PlatformError("conflict");
      await db.query("UPDATE gv.claim SET item_id=$2,agency_id=$3,itinerary_id=$4,state='verified',assigned_to=$5 WHERE id=$1",[claimId,item.id,item.agency_id,item.itinerary_id,actorId]);
    } else throw new PlatformError("invalid");
    await db.query("UPDATE gv.claim SET revision=revision+1 WHERE id=$1",[claimId]);
    await audit(db,actorId,"claim-"+operation,claimId,claim);
  });
}

export async function uploadEvidence(actor: Actor, record: string, file: File) {
  requireRecovery();
  if (!actor.id || file.size>2_000_000 || !["image/jpeg","image/png"].includes(file.type)) throw new PlatformError("invalid");
  const input = Buffer.from(await file.arrayBuffer());
  const scanner = process.env.GV_PRIVATE_SCAN_URL;
  if (!scanner || !process.env.GV_PRIVATE_SCAN_TOKEN) throw new PlatformError("dependency");
  const scannerUrl = new URL(scanner);
  if (scannerUrl.protocol!=="https:" && !(process.env.GV_FIXTURE==="local" && !process.env.VERCEL && scannerUrl.hostname==="127.0.0.1")) throw new PlatformError("dependency");
  await transaction(async (db) => {
    await checkWriter(db,actor);
    const row = (await db.query<Recovery>("SELECT * FROM gv.recovery WHERE id=$1 FOR UPDATE",[id(record)])).rows[0];
    if (!row || !recoveryAccess(actor,row) || row.custody!=="held") throw new PlatformError("missing");
    const image = sharp(input,{limitInputPixels:16_000_000,failOn:"warning"});
    const metadata = await image.metadata().catch(() => null);
    if (!metadata || !["jpeg","png"].includes(metadata.format) || metadata.pages && metadata.pages>1) throw new PlatformError("invalid");
    const scanned = await fetch(scannerUrl, { method:"POST", redirect:"error", signal:AbortSignal.timeout(3000),
      headers:{"Content-Type":"application/octet-stream",Authorization:`Bearer ${process.env.GV_PRIVATE_SCAN_TOKEN}`},
      body:new Uint8Array(input) });
    if (!scanned.ok || (await scanned.json()).clean !== true) throw new PlatformError("dependency");
    const bytes = await image.rotate().resize({width:1800,height:1800,fit:"inside",withoutEnlargement:true}).webp({quality:83}).toBuffer();
    const hash = createHash("sha256").update(bytes).digest("hex");
    const evidence = await db.query("INSERT INTO gv.private_evidence(item_id,hash,encrypted) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING RETURNING id",[row.id,hash,protect(bytes,"evidence:"+row.id)]);
    if (evidence.rowCount) await audit(db,actor.id,"recovery-evidence-upload",row.id,row);
  });
}

export async function downloadEvidence(actor: Actor, evidence: string) {
  requireRecovery();
  return transaction(async (db) => {
    const row = (await db.query<{encrypted:Buffer} & Recovery>("SELECT r.*,e.encrypted FROM gv.private_evidence e JOIN gv.recovery r ON r.id=e.item_id WHERE e.id=$1",[id(evidence)])).rows[0];
    if (!row || !recoveryAccess(actor,row) || row.custody==="disposed") throw new PlatformError("missing");
    await audit(db,actor.id,"recovery-evidence-download",row.id,row);
    return reveal(row.encrypted,"evidence:"+row.id);
  });
}
