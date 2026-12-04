import "server-only";
import type { PoolClient } from "pg";
import { audit, database, field, id, PlatformError, revision, transaction, uuid } from "./db";
import { bundles, canAssign, globalScope, hasCapability, type Actor, type Assignment, type Bundle } from "./permissions";
import { emailAddress, emailList } from "./config";

export const publisherAllowlist = emailList(process.env.NEWS_PUBLISHER_EMAILS);
export const revokedEmails = emailList(process.env.NEWS_REVOKED_EMAILS);

type Account = { id: string; email: string; display_name: string; status: string; sessions_after: Date; invitation_expires: Date | null; last_activity: Date | null; revision: number };
export async function findAccount(email: string) {
  if (!process.env.GV_DATABASE_URL) return null;
  const result = await database().query<Account>("SELECT * FROM gv.account WHERE email=$1", [email]);
  return result.rows[0] ?? null;
}

export async function canAuthenticate(email: string, linkIssuedAt?: Date) {
  if (revokedEmails.includes(email)) return false;
  const account = await findAccount(email);
  if (!account) return publisherAllowlist.includes(email);
  if (linkIssuedAt && linkIssuedAt < account.sessions_after) return false;
  return account.status === "active" || (account.status === "invited" && !!account.invitation_expires && account.invitation_expires.getTime() > Date.now());
}

export async function acceptSignIn(email: string, request: boolean) {
  if (!await canAuthenticate(email)) return false;
  const account = await findAccount(email);
  if (request || !account || account.status === "active") return true;
  return transaction(async (db) => {
    const result = await db.query("UPDATE gv.account SET status='active', invitation_expires=NULL, revision=revision+1, sessions_after=clock_timestamp() WHERE id=$1 AND status='invited' AND invitation_expires>now() RETURNING id", [account.id]);
    if (!result.rowCount) return false;
    await audit(db, account.id, "invitation-accepted", account.id);
    return true;
  });
}

export async function resolveActor(email: string, issued: number | null): Promise<Actor | null> {
  if (revokedEmails.includes(email)) return null;
  const account = await findAccount(email);
  if (!account) return publisherAllowlist.includes(email) ? {
    id: null, email, name: email, fresh: false, assignments: [
      { ...globalScope, bundle: "publisher" }, { ...globalScope, bundle: "moderator" },
    ],
  } : null;
  if (account.status !== "active" || !issued || issued < account.sessions_after.getTime()) return null;
  const grants = await database().query<Assignment>("SELECT bundle,agency_id,itinerary_id FROM gv.assignment WHERE account_id=$1", [account.id]);
  await database().query("UPDATE gv.account SET last_activity=now() WHERE id=$1 AND (last_activity IS NULL OR last_activity<now()-interval '5 minutes')", [account.id]);
  return { id: account.id, email, name: account.display_name, fresh: Date.now() - issued < 15 * 60_000, sessionAt: issued, assignments: grants.rows };
}

export async function checkWriter(db:PoolClient,actor:Actor) {
  if (!actor.id || !actor.sessionAt) throw new PlatformError("denied");
  await db.query("SELECT pg_advisory_xact_lock_shared(3967103)");
  const account=(await db.query<Account>("SELECT * FROM gv.account WHERE id=$1 FOR SHARE",[actor.id])).rows[0];
  if (account?.status!=="active"||actor.sessionAt<account.sessions_after.getTime()) throw new PlatformError("denied");
  const current=(await db.query<Assignment>("SELECT bundle,agency_id,itinerary_id FROM gv.assignment WHERE account_id=$1",[actor.id])).rows;
  const key=(grant:Assignment)=>[grant.bundle,grant.agency_id,grant.itinerary_id].join(":");
  if (actor.assignments.length!==current.length||actor.assignments.some((grant)=>!current.some((entry)=>key(entry)===key(grant)))) throw new PlatformError("denied");
}

export async function listAccounts(actor: Actor, page: number, query: string) {
  if (!hasCapability(actor, "users", globalScope)) throw new PlatformError("denied");
  return (await database().query<Account & { assignments: (Assignment & { id: string })[] }>(`
    SELECT a.*, coalesce((SELECT jsonb_agg(jsonb_build_object('id',g.id,'bundle',g.bundle,'agency_id',g.agency_id,'itinerary_id',g.itinerary_id) ORDER BY g.bundle) FROM gv.assignment g WHERE g.account_id=a.id),'[]') assignments
    FROM gv.account a WHERE strpos(lower(a.display_name||' '||a.email),lower($1))>0 OR $1=''
    ORDER BY display_name, id LIMIT 21 OFFSET $2`, [query, (page - 1) * 20])).rows;
}

export async function changeAccount(actor: Actor, operation: string, form: FormData) {
  const sessionAt = actor.sessionAt;
  if (!actor.id || !sessionAt || !hasCapability(actor, "users", globalScope)) throw new PlatformError("denied");
  if (!actor.fresh) throw new PlatformError("reauthenticate");
  await transaction(async (db) => {
    await db.query("SELECT pg_advisory_xact_lock(3967103)");
    const authority = await db.query(`SELECT 1 FROM gv.account a JOIN gv.assignment g ON g.account_id=a.id
      WHERE a.id=$1 AND a.status='active' AND a.sessions_after<=$2
        AND g.bundle IN ('technical','corporate') AND g.agency_id IS NULL AND g.itinerary_id IS NULL`,
      [actor.id, new Date(sessionAt)]);
    if (!authority.rowCount) throw new PlatformError("denied");
    if (operation === "invite") {
      const email = field(form, "email", 254, true).toLowerCase();
      const name = field(form, "name", 120, true);
      if (!emailAddress.test(email) || revokedEmails.includes(email)) throw new PlatformError("invalid");
      const result = await db.query("INSERT INTO gv.account(email,display_name,status,invitation_expires) VALUES ($1,$2,'invited',now()+interval '72 hours') ON CONFLICT DO NOTHING RETURNING id", [email, name]);
      if (!result.rowCount) throw new PlatformError("conflict");
      if (publisherAllowlist.includes(email)) {
        await db.query("INSERT INTO gv.assignment(account_id,bundle) VALUES ($1,'publisher'),($1,'moderator')", [result.rows[0].id]);
      }
      await audit(db, actor.id, "account-invited", result.rows[0].id);
      return;
    }
    const target = id(field(form, "id", 36, true));
    if (target === actor.id) throw new PlatformError("denied");
    const found = await db.query<Account>("SELECT * FROM gv.account WHERE id=$1 FOR UPDATE", [target]);
    if (!found.rowCount) throw new PlatformError("missing");
    if (found.rows[0].revision !== revision(form)) throw new PlatformError("conflict");
    const privileged = await db.query("SELECT bundle FROM gv.assignment WHERE account_id=$1 AND bundle IN ('technical','corporate')", [target]);
    if (privileged.rows.some((row) => row.bundle === "technical" || !hasCapability(actor, "infrastructure", globalScope))) throw new PlatformError("denied");

    if (operation === "grant" || operation === "remove-grant") {
      if (operation === "remove-grant") {
        const removed = await db.query("DELETE FROM gv.assignment WHERE id=$1 AND account_id=$2", [id(field(form, "grant", 36, true)), target]);
        if (!removed.rowCount) throw new PlatformError("missing");
      } else {
        const bundle = field(form, "bundle", 32, true) as Bundle;
        const agency = field(form, "agency", 36);
        const itinerary = field(form, "itinerary", 36);
        const grant = { bundle, agency_id: agency || null, itinerary_id: itinerary || null };
        if (!Object.hasOwn(bundles, bundle) || !canAssign(actor, grant) || (bundle === "corporate" && (agency || itinerary))) throw new PlatformError("denied");
        if (["agency-it", "custodian", "service-agent"].includes(bundle) && !agency && !itinerary && !hasCapability(actor, "infrastructure", globalScope)) throw new PlatformError("denied");
        if (["publisher", "moderator"].includes(bundle) && (agency || itinerary)) throw new PlatformError("invalid");
        for (const [kind, key] of [["agencies", agency], ["itineraries", itinerary]]) {
          if (!key) continue;
          if (!uuid.test(key) || !(await db.query("SELECT 1 FROM gv.content WHERE kind=$1 AND id=$2 AND state<>'archived'", [kind, key])).rowCount) throw new PlatformError("invalid");
        }
        await db.query("INSERT INTO gv.assignment(account_id,bundle,agency_id,itinerary_id) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING", [target, bundle, grant.agency_id, grant.itinerary_id]);
      }
      await db.query("UPDATE gv.account SET revision=revision+1 WHERE id=$1", [target]);
    } else {
      const from = found.rows[0].status;
      const to = operation === "revoke" ? "revoked" :
        operation === "suspend" && from === "active" ? "suspended" :
        operation === "reinvite" && ["suspended","revoked","invited"].includes(from) ? "invited" :
        operation === "invalidate" && from === "active" ? "active" : null;
      if (!to) throw new PlatformError("invalid");
      await db.query("UPDATE gv.account SET status=$2, revision=revision+1, sessions_after=clock_timestamp(), invitation_expires=CASE WHEN $2='invited' THEN now()+interval '72 hours' ELSE NULL END WHERE id=$1", [target, to]);
    }
    await audit(db, actor.id, `account-${operation}`, target);
  });
}
