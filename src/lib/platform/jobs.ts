import "server-only";
import { timingSafeEqual } from "node:crypto";
import { database, transaction } from "./db";
import { contactMail } from "./config";

export function runAuthorized(request:Request) {
  const expected=process.env.GV_CRON_SECRET;
  if (!expected || expected.length<32) return false;
  const actual=request.headers.get("authorization")??"";
  const a=Buffer.from(actual),b=Buffer.from("Bearer "+expected);
  return a.length===b.length&&timingSafeEqual(a,b);
}

type Job={id:string;event:string;subject:string;recipient_account:string|null;attempts:number};
async function send(row:Job) {
  const mail=contactMail();
  if (!mail) return false;
  const recipient=row.recipient_account
    ?(await database().query<{email:string}>("SELECT email FROM gv.account WHERE id=$1 AND status='active'",[row.recipient_account])).rows[0]?.email
    :mail.to;
  if (!recipient) return false;
  const base=process.env.AUTH_URL;
  if (!base || !base.startsWith("https://")) return false;
  const link=new URL(row.event==="enquiry-received"?"/fr/admin/inbox":row.event==="claim-assigned"?"/fr/admin/recovery":"/fr/admin",base);
  const result=await fetch("https://api.resend.com/emails", {
    method:"POST",redirect:"error",signal:AbortSignal.timeout(3000),
    headers:{"Content-Type":"application/json",Authorization:`Bearer ${mail.key}`,"Idempotency-Key":"gv:"+row.id},
    body:JSON.stringify({from:mail.from,to:[recipient],subject:"Galaxie Voyages · Suivi administratif / Staff follow-up",
      text:`Consultez votre espace sécurisé. Open your secure workspace.\n\n${link}`}),
  }).catch(()=>null);
  return result?.ok===true;
}

export async function maintenance() {
  const pruned=await transaction(async (db)=>{
    const [rate,requests]=await Promise.all([
      db.query("DELETE FROM gv.public_rate WHERE window_start<now()-interval '2 days'"),
      db.query("DELETE FROM gv.request_receipt WHERE created_at<now()-interval '7 days'"),
    ]);
    return (rate.rowCount??0)+(requests.rowCount??0);
  });
  if (process.env.GV_NOTIFY_APPROVED!=="true") return {pruned,sent:0};
  const rows=await transaction(async (db)=>(await db.query<Job>(`WITH chosen AS (
     SELECT id FROM gv.notification WHERE result='pending' AND due_at<=now()
       AND (lease_until IS NULL OR lease_until<=now()) ORDER BY due_at LIMIT 8 FOR UPDATE SKIP LOCKED
    ) UPDATE gv.notification n SET lease_until=now()+interval '5 minutes',attempts=attempts+1
      FROM chosen WHERE n.id=chosen.id RETURNING n.id,n.event,n.subject,n.recipient_account,n.attempts`)).rows);
  let sent=0;
  for (const row of rows) {
    const ok=await send(row).catch(()=>false);
    const state=ok?"sent":row.attempts>=4?"unavailable":"pending";
    await database().query(`UPDATE gv.notification SET result=$2,lease_until=NULL,due_at=now()+($3::int*interval '1 minute'),
      finished_at=CASE WHEN $2='pending' THEN NULL ELSE now() END WHERE id=$1 AND attempts=$4`,
      [row.id,state,5*row.attempts,row.attempts]);
    if(ok) sent++;
  }
  return {pruned,sent};
}
