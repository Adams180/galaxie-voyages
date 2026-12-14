import "server-only";
import { audit, database, field, id, PlatformError, revision, transaction } from "./db";
import { assertScope } from "./catalog";
import { contactMail, emailAddress } from "./config";
import { checkWriter } from "./accounts";
import { globalScope, hasCapability, type Actor, type Scope } from "./permissions";
import { publicField, receipt, reference, seal, unseal } from "./private";

type Entry = Scope & {id:string;reference:string;category:string;assigned_to:string|null;state:string;revision:number;private_payload:Buffer|null;created_at:Date;legal_hold:boolean};
const topics = ["contact","rental","deposit"] as const;
const allowed = ["name","phone","email","message","departureDate","returnDate","pickup","destination","passengers","busType","dropoffDate","pickupDate","returnDestination"] as const;

export function enquiryInput(values: Record<string,unknown>) {
  const data: Record<string,string> = {};
  for (const key of allowed) {
    const value = publicField(values[key],key==="message"?4000:200,key==="name"||key==="phone");
    if (value) data[key]=value;
  }
  if (data.email && !emailAddress.test(data.email)) throw new PlatformError("invalid");
  return data;
}

export async function acceptEnquiry(topic:string, data:Record<string,string>, token:unknown, agency:string|null) {
  if (!(topics as readonly string[]).includes(topic) || topic==="contact"&&!data.message) throw new PlatformError("invalid");
  if (!process.env.GV_DATABASE_URL || !process.env.GV_PRIVATE_DATA_KEY) {
    return {reference:null, accepted:false, sent:await notify(topic,data)};
  }
  return transaction(async (db) => {
    const scope = {agency_id:agency,itinerary_id:null};
    if (agency) await assertScope(db,scope);
    const ref = reference("GVE");
    const previous = await receipt(db,"enquiry",id(token),{topic,data,agency},ref);
    if (previous) return {reference:previous, accepted:true,sent:false};
    const row = (await db.query<{id:string}>("INSERT INTO gv.enquiry(reference,category,agency_id) VALUES ($1,$2,$3) RETURNING id",[ref,topic,agency])).rows[0];
    await db.query("UPDATE gv.enquiry SET private_payload=$2 WHERE id=$1",[row.id,seal(data,"enquiry:"+row.id)]);
    await audit(db,null,"enquiry-received",row.id,scope);
    if (process.env.GV_NOTIFY_APPROVED==="true") await db.query("INSERT INTO gv.notification(event,subject) VALUES ('enquiry-received',$1) ON CONFLICT DO NOTHING",[row.id]);
    return {reference:ref,accepted:true,sent:false};
  });
}

async function notify(topic:string,data:Record<string,string>) {
  const mail = contactMail();
  if (!mail) return false;
  const response = await fetch("https://api.resend.com/emails",{
    method:"POST",redirect:"error",signal:AbortSignal.timeout(5000),
    headers:{Authorization:`Bearer ${mail.key}`,"Content-Type":"application/json"},
    body:JSON.stringify({from:mail.from,to:[mail.to],subject:`Galaxie Voyages · ${topic}`,
      text:Object.entries(data).map(([key,value])=>`${key}: ${value}`).join("\n"),
      ...(data.email?{reply_to:data.email}:{})}),
  }).catch(() => null);
  if (!response?.ok) throw new PlatformError("dependency");
  return true;
}

export async function enquiryList(actor:Actor,page:number,query:string) {
  const grants=actor.assignments.filter((grant)=>hasCapability({...actor,assignments:[grant]},"enquiries",grant)&&!grant.itinerary_id);
  if (!grants.length) throw new PlatformError("denied");
  return (await database().query<Omit<Entry,"private_payload">>(`SELECT id,reference,category,agency_id,state,assigned_to,revision,created_at
    FROM gv.enquiry c WHERE ($2='' OR reference=upper($2) OR state=$2) AND EXISTS (
    SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid) WHERE g.agency_id IS NULL OR g.agency_id=c.agency_id)
    ORDER BY created_at DESC LIMIT 21 OFFSET $3`,[JSON.stringify(grants),query,(page-1)*20])).rows;
}

export async function enquiryDetail(actor:Actor, identifier:string) {
  return transaction(async (db) => {
    const row=(await db.query<Entry>("SELECT *,NULL::uuid itinerary_id FROM gv.enquiry WHERE id=$1",[id(identifier)])).rows[0];
    if (!row || !hasCapability(actor,"enquiries",row)) throw new PlatformError("missing");
    await audit(db,actor.id,"enquiry-view",row.id,row);
    const messages=(await db.query<{created_at:Date;private_payload:Buffer}>("SELECT created_at,private_payload FROM gv.correspondence WHERE enquiry_id=$1 ORDER BY created_at",[row.id])).rows;
    const {private_payload,...record}=row;
    return {record, data:unseal<Record<string,string>>(private_payload,"enquiry:"+row.id),
      messages:messages.map((message)=>({date:message.created_at,text:unseal<string>(message.private_payload,"enquiry-message:"+row.id)}))};
  });
}

export async function changeEnquiry(actor:Actor, operation:string,form:FormData) {
  if (!actor.id) throw new PlatformError("denied");
  const actorId=actor.id;
  await transaction(async (db) => {
    await checkWriter(db,actor);
    const row=(await db.query<Entry>("SELECT *,NULL::uuid itinerary_id FROM gv.enquiry WHERE id=$1 FOR UPDATE",[id(field(form,"id",36,true))])).rows[0];
    if (!row || !hasCapability(actor,"enquiries",row)) throw new PlatformError("missing");
    if (row.revision!==revision(form)) throw new PlatformError("conflict");
    if (!row.private_payload) throw new PlatformError("invalid");
    if (operation==="hold" || operation==="release-hold") {
      if (!actor.fresh || !hasCapability(actor,"users",globalScope)) throw new PlatformError("denied");
      await db.query("UPDATE gv.enquiry SET legal_hold=$2,revision=revision+1 WHERE id=$1",[row.id,operation==="hold"]);
      await audit(db,actorId,"enquiry-"+operation,row.id,row);
      return;
    }
    if (operation==="dispatch") {
      const agency=id(field(form,"agency",36,true));
      const scope={agency_id:agency,itinerary_id:null};
      if (!hasCapability(actor,"enquiries",scope)) throw new PlatformError("denied");
      await assertScope(db,scope);
      await db.query("UPDATE gv.enquiry SET agency_id=$2,assigned_to=NULL WHERE id=$1",[row.id,agency]);
    } else if (operation==="assign") {
      await db.query("UPDATE gv.enquiry SET assigned_to=$2,state='review' WHERE id=$1",[row.id,actorId]);
    } else if (operation==="note") {
      const note=field(form,"message",3000,true);
      await db.query("INSERT INTO gv.correspondence(kind,enquiry_id,actor,private_payload) VALUES ('enquiry',$1,$2,$3)",[row.id,actorId,seal(note,"enquiry-message:"+row.id)]);
    } else if (["resolved","spam","review"].includes(operation)) {
      await db.query("UPDATE gv.enquiry SET state=$2 WHERE id=$1",[row.id,operation]);
    } else throw new PlatformError("invalid");
    await db.query(`UPDATE gv.enquiry SET revision=revision+1,
      closed_at=CASE WHEN state IN ('resolved','spam') THEN clock_timestamp() ELSE NULL END WHERE id=$1`,[row.id]);
    await audit(db,actorId,"enquiry-"+operation,row.id,row);
  });
}
