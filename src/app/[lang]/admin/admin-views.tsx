import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
import { AdminForm, Submit } from "@/components/admin/AdminForm";
import AlbumPicker from "@/components/admin/AlbumPicker";
import { adminMutation } from "./actions";
import { bundles, globalScope, hasCapability, type Actor } from "@/lib/platform/permissions";
import { base, inputs, modules, type Kind, type Payload } from "@/lib/platform/catalog-model";
import { getContent,listContent,lookupOptions,recordScope } from "@/lib/platform/catalog";
import { database,id } from "@/lib/platform/db";
import { listAccounts } from "@/lib/platform/accounts";
import { listMedia,mediaOptions } from "@/lib/platform/media";
import { categories,recoveryDetails,recoveryLists } from "@/lib/platform/recovery";
import { enquiryDetail,enquiryList } from "@/lib/platform/enquiries";
import { configured } from "@/lib/platform/config";

export type Lang="fr"|"en";
export const phrase=(lang:Lang,...[fr,en]:readonly [string,string])=>lang==="fr"?fr:en;
type Options=Awaited<ReturnType<typeof lookupOptions>>;
type Query={page:number;q:string;state:string};
const titles:Record<string,[string,string]>={
  draft:["Brouillon","Draft"],review:["En révision","In review"],approved:["Approuvé","Approved"],scheduled:["Planifié","Scheduled"],
  published:["Publié","Published"],unpublished:["Dépublié","Unpublished"],archived:["Archivé","Archived"],
  invited:["Invité","Invited"],active:["Actif","Active"],suspended:["Suspendu","Suspended"],revoked:["Révoqué","Revoked"],
  held:["En garde","In custody"],"transfer-pending":["Transfert en attente","Transfer pending"],returned:["Restitué","Returned"],
  disposed:["Éliminé","Disposed"],closed:["Clos","Closed"],pending:["En attente","Pending"],verified:["Vérifié","Verified"],
  rejected:["Refusé","Rejected"],resolved:["Résolu","Resolved"],spam:["Indésirable","Spam"],new:["Nouveau","New"],
  technical:["Super administrateur","Technical super administrator"],corporate:["Administration centrale","Corporate administrator"],
  publisher:["Publication","Communications publisher"],editor:["Rédaction","Content editor"],"agency-it":["Informatique d’agence","Agency IT"],
  custodian:["Garde des objets","Lost-property custodian"],moderator:["Modération","Comment moderator"],
  "service-agent":["Service clientèle","Customer service"],viewer:["Consultation","Read-only viewer"],
  contact:["Contact","Contact"],rental:["Location","Rental"],deposit:["Dépôt","Drop-off"],
};
const toolsText:Record<string,[string,string]>={
  register:["Enregistrer","Register"],correct:["Corriger","Correct"],receive:["Confirmer la réception","Confirm receipt"],
  transfer:["Proposer le transfert","Propose transfer"],return:["Confirmer la remise","Confirm handover"],verify:["Vérifier","Verify"],
  close:["Clore","Close"],dispose:["Appliquer la rétention","Apply retention"],assign:["M’attribuer","Assign to me"],
  hold:["Suspendre la suppression","Place retention hold"],"release-hold":["Lever la suspension","Release retention hold"],
  reply:["Consigner la réponse","Record response"],reject:["Refuser","Reject"],dispatch:["Affecter à l’agence","Route to agency"],
  note:["Ajouter la note","Add note"],approve:["Approuver","Approve"],publish:["Publier","Publish"],unpublish:["Dépublier","Unpublish"],
  archive:["Archiver","Archive"],schedule:["Planifier","Schedule"],review:["Soumettre à la revue","Submit for review"],
  reinvite:["Renouveler l’invitation","Renew invitation"],revoke:["Révoquer","Revoke"],suspend:["Suspendre","Suspend"],
  invalidate:["Révoquer les sessions","Revoke sessions"],restore:["Restaurer","Restore"],
};
export function label(lang:Lang,key:string) {const pair=titles[key]??toolsText[key];return pair?phrase(lang,...pair):key;}
const date=(value:Date|string|null,lang:Lang)=>value?new Intl.DateTimeFormat(lang,{dateStyle:"medium",timeStyle:"short",timeZone:"Africa/Douala"}).format(new Date(value)):"—";
const title=(data:Payload,lang:Lang)=>String(data[lang==="fr"?"frTitle":"enTitle"]??data.frTitle??"");
function Badge({lang,value}:{lang:Lang;value:string}){return <span className="gv-ad-status" data-status={value}>{label(lang,value)}</span>;}
const blank=(lang:Lang)=>phrase(lang,"Aucun résultat.","No results.");

export function Filter({lang,query,states=false}:{lang:Lang;query:Query;states?:boolean}) {
  return <form className="gv-ad-filter" method="get">
    <label>{phrase(lang,"Rechercher","Search")}<input type="search" name="q" maxLength={80} defaultValue={query.q}/></label>
    {states&&<label>{phrase(lang,"État","Status")}<select name="state" defaultValue={query.state}><option value="">{phrase(lang,"Tous","All")}</option>{["draft","review","approved","scheduled","published","unpublished","archived"].map((state)=><option key={state} value={state}>{label(lang,state)}</option>)}</select></label>}
    <button className="gv-ad-button gv-ad-secondary">{phrase(lang,"Filtrer","Filter")}</button>
  </form>;
}

function Pager({lang,query,more}:{lang:Lang;query:Query;more:boolean}) {
  const href=(page:number)=>"?" + new URLSearchParams({page:String(page),q:query.q,state:query.state}).toString();
  if (!more&&query.page===1) return null;
  return <nav className="gv-ad-pager" aria-label={phrase(lang,"Pagination","Pagination")}>
    {query.page>1&&<Link href={href(query.page-1)}>{phrase(lang,"Précédent","Previous")}</Link>}
    <span>{phrase(lang,"Page","Page")} {query.page}</span>
    {more&&<Link href={href(query.page+1)}>{phrase(lang,"Suivant","Next")}</Link>}
  </nav>;
}

function Form({lang,area,record,operation,children}:{lang:Lang;area:string;record?:{id:string;revision?:number};operation?:string;children:ReactNode}) {
  return <AdminForm action={adminMutation} className="gv-ad-form">
    <input type="hidden" name="lang" value={lang}/><input type="hidden" name="area" value={area}/>
    {record&&<input type="hidden" name="id" value={record.id}/>}
    {record?.revision&&<input type="hidden" name="revision" value={record.revision}/>}
    {operation&&<input type="hidden" name="op" value={operation}/>}
    {children}
  </AdminForm>;
}
const localized=(lang:Lang,fr:string,en:string)=>phrase(lang,fr,en);
function ScopeField({lang,options,kind,name,value,required=false}:{lang:Lang;options:Options;kind:"agencies"|"itineraries";name:string;value?:string;required?:boolean}) {
  return <select name={name} defaultValue={value??""} required={required}>
    <option value="">{kind==="agencies"?localized(lang,"— Agence —","— Agency —"):localized(lang,"— Itinéraire —","— Itinerary —")}</option>
    {options.filter((option)=>option.kind===kind).map((option)=><option value={option.id} key={option.id}>{title(option.draft,lang)}</option>)}
  </select>;
}

function LinkRows({lang,rows}:{lang:Lang;rows:{key:string;label:string;href:string;meta?:string;state?:string}[]}) {
  return rows.length?<ul className="gv-ad-list">{rows.map((row)=><li key={row.key}><Link href={row.href}><span><strong>{row.label}</strong>{row.meta&&<small>{row.meta}</small>}</span>{row.state&&<Badge lang={lang} value={row.state}/>}<span aria-hidden="true">→</span></Link></li>)}</ul>:<p className="gv-ad-empty">{blank(lang)}</p>;
}

export async function Dashboard({lang,actor,query}:{lang:Lang;actor:Actor;query:Query}) {
  const rows=await listContent(actor,null,query.page,query.q,query.state);
  const counts=(await database().query<{state:string;count:string}>(`SELECT c.state,count(*) FROM gv.content c
    WHERE EXISTS (SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid,itinerary_id uuid)
    WHERE (g.agency_id IS NULL OR g.agency_id=c.agency_id OR (c.kind='agencies' AND g.agency_id=c.id))
      AND (g.itinerary_id IS NULL OR g.itinerary_id=c.itinerary_id OR (c.kind='itineraries' AND g.itinerary_id=c.id))) GROUP BY c.state`,
      [JSON.stringify(actor.assignments.filter((grant)=>hasCapability({...actor,assignments:[grant]},"read",grant)))])).rows;
  return <>
    <div className="gv-ad-kpis">
      {["draft","review","scheduled","published"].map((key)=><div className="gv-ad-panel" key={key}><span>{label(lang,key)}</span><strong>{counts.find((row)=>row.state===key)?.count??"0"}</strong></div>)}
    </div>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Activité éditoriale","Publishing activity")}</h2><Filter lang={lang} query={query} states/>
      <LinkRows lang={lang} rows={rows.slice(0,20).map((row)=>({key:row.id,label:title(row.draft,lang),meta:modules[row.kind][lang==="fr"?0:1],href:`/${lang}/admin/${row.kind}/${row.id}`,state:row.state}))}/>
      <Pager lang={lang} query={query} more={rows.length>20}/>
    </section>
  </>;
}

export async function Catalog({lang,actor,module,record,query}:{lang:Lang;actor:Actor;module:Kind;record?:string;query:Query}) {
  if (!record) {
    const rows=await listContent(actor,module,query.page,query.q,query.state);
    return <section className="gv-ad-panel">
      {hasCapability(actor,"edit")&&<Link className="gv-ad-button" href={`/${lang}/admin/${module}/new`}>{phrase(lang,"Ajouter","Add record")}</Link>}
      {module==="gallery"&&hasCapability(actor,"media")&&<Link className="gv-ad-button gv-ad-secondary" href={`/${lang}/admin/media`}>{phrase(lang,"Médiathèque","Media library")}</Link>}
      <Filter lang={lang} query={query} states/>
      <LinkRows lang={lang} rows={rows.slice(0,20).map((row)=>({key:row.id,label:title(row.draft,lang),meta:row.slug,href:`/${lang}/admin/${module}/${row.id}`,state:row.state}))}/>
      <Pager lang={lang} query={query} more={rows.length>20}/>
    </section>;
  }
  const entry=record==="new"?null:await getContent(actor,record);
  const item=entry?.value;
  const options=await lookupOptions(actor);
  const media=await mediaOptions(actor);
  const data=item?.draft??{};
  const scope=item?recordScope(item):undefined;
  const edit=hasCapability(actor,"edit",scope);
  const readOnly=!edit||item?.state==="archived";
  return <>
    <section className="gv-ad-panel">
      {item&&<p><Badge lang={lang} value={item.state}/> {phrase(lang,"Révision","Revision")} {item.revision}</p>}
      <Form lang={lang} area={module} record={item} operation="save">
        <fieldset disabled={readOnly}><legend>{phrase(lang,"Contenu","Content")}</legend><div className="gv-ad-grid">
          {!item&&<>
            <label>{phrase(lang,"Identifiant de l’URL (facultatif)","URL identifier (optional)")}<input name="slug" maxLength={100}/></label>
            {module!=="agencies"&&<label>{phrase(lang,"Agence propriétaire","Owning agency")}<ScopeField lang={lang} options={options} kind="agencies" name="agency"/></label>}
            {module!=="itineraries"&&<label>{phrase(lang,"Itinéraire associé","Related itinerary")}<ScopeField lang={lang} options={options} kind="itineraries" name="itinerary"/></label>}
          </>}
          {[...base,...inputs[module]].map(([key,fr,en,type,required])=>{
            const current=data[key];
            const value=Array.isArray(current)?current.join("\n"):String(current??"");
            if (key==="images") return <AlbumPicker key={key} initial={Array.isArray(current)?current:[]} assets={media.map((image)=>({id:image.id,label:image.url.startsWith("/api/")?image.id.slice(0,8):image.url}))} lang={lang}/>;
            return <label key={key} className={type==="long"?"gv-ad-wide":undefined}>{phrase(lang,fr,en)}
              {type==="long"||type==="lines"&&key!=="images"?<textarea name={key} rows={type==="long"?5:3} maxLength={8000} defaultValue={value} required={required}/>:
                type==="check"?<input name={key} type="checkbox" defaultChecked={current===true}/>:
                type==="agency"?<ScopeField lang={lang} options={options} kind="agencies" name={key} value={value}/>:
                type==="media"?<select name={key} defaultValue={value}><option value="">—</option>{media.map((m)=><option value={m.id} key={m.id}>{m.url.startsWith("/api/")?m.id.slice(0,8):m.url}</option>)}</select>:
                <input name={key} type={type==="date"?"datetime-local":type==="number"?"number":"text"} step={type==="number"?"any":undefined} maxLength={500} defaultValue={type==="date"?value.slice(0,16):value} required={required}/>}
            </label>;
          })}
        </div></fieldset>
        {!readOnly&&<Submit>{phrase(lang,"Enregistrer le brouillon","Save draft")}</Submit>}
      </Form>
    </section>
    {item&&<section className="gv-ad-panel"><h2>{phrase(lang,"Publication et versions","Publication and revisions")}</h2>
      <Link href={`/${lang}/admin/${module}/${item.id}/preview`}>{phrase(lang,"Prévisualiser le brouillon","Preview draft")}</Link>
      <div className="gv-ad-operation">
        {(item.state==="draft"&&edit||item.state==="review"&&hasCapability(actor,"review",scope))&&<Form lang={lang} area={module} record={item} operation={item.state==="draft"?"review":"approve"}><Submit secondary>{label(lang,item.state==="draft"?"review":"approve")}</Submit></Form>}
        {hasCapability(actor,"publish",scope)&&item.state!=="archived"&&<Form lang={lang} area={module} record={item}>
          <div className="gv-ad-operation">{["publish","unpublish","archive"].map((op)=><Submit key={op} name="op" value={op} secondary={op!=="publish"}>{label(lang,op)}</Submit>)}</div>
          <label>{phrase(lang,"Date de publication (UTC)","Publication time (UTC)")}<input type="datetime-local" name="scheduled"/></label><Submit name="op" value="schedule" secondary>{label(lang,"schedule")}</Submit>
        </Form>}
      </div>
      {entry?.history.map((version)=><details key={version.revision} className="gv-ad-version"><summary>{phrase(lang,"Révision","Revision")} {version.revision} · {label(lang,version.state)} · {date(version.happened_at,lang)}</summary>
        <dl>{Object.keys({...version.data,...data}).filter((key)=>JSON.stringify(version.data[key])!==JSON.stringify(data[key])).map((key)=><div key={key}><dt>{[...base,...inputs[module]].find(([field])=>field===key)?.[lang==="fr"?1:2]??key}</dt><dd><del>{String(version.data[key]??"—")}</del> → {String(data[key]??"—")}</dd></div>)}</dl>
        {edit&&<Form lang={lang} area={module} record={item} operation="restore"><input type="hidden" name="restore" value={version.revision}/><Submit secondary>{label(lang,"restore")}</Submit></Form>}
      </details>)}
    </section>}
  </>;
}

export async function Preview({lang,actor,record,module}:{lang:Lang;actor:Actor;record:string;module:Kind}) {
  const {value}=await getContent(actor,record);
  if (value.kind!==module) return <p>{blank(lang)}</p>;
  return <article className="gv-ad-panel"><h2>{title(value.draft,lang)}</h2>
    <p className="whitespace-pre-wrap">{String(value.draft[lang==="fr"?"frBody":"enBody"]??"")}</p>
    <dl>{inputs[module].filter(([key])=>value.draft[key]!==undefined).map(([key,fr,en])=><div key={key}><dt>{phrase(lang,fr,en)}</dt><dd>{String(value.draft[key])}</dd></div>)}</dl>
  </article>;
}

export async function Accounts({lang,actor,query}:{lang:Lang;actor:Actor;query:Query}) {
  const [accounts,options]=await Promise.all([listAccounts(actor,query.page,query.q),lookupOptions(actor)]);
  const tech=hasCapability(actor,"infrastructure",globalScope);
  return <>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Inviter un collaborateur","Invite a colleague")}</h2>
      <p>{phrase(lang,"L’invitation est valable 72 heures. Le collaborateur demande son lien de connexion depuis l’espace administratif.","Invitations expire after 72 hours. The employee requests their sign-in link from the administration workspace.")}</p>
      <Form lang={lang} area="users" operation="invite">
        <div className="gv-ad-grid"><label>{phrase(lang,"Nom complet","Full name")}<input name="name" maxLength={120} required/></label><label>{phrase(lang,"Courriel","Email")}<input name="email" type="email" maxLength={254} required/></label></div>
        <Submit>{phrase(lang,"Créer l’invitation","Create invitation")}</Submit>
      </Form>
    </section>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Comptes et accès","Accounts and access")}</h2><Filter lang={lang} query={query}/>
    {accounts.slice(0,20).map((account)=><details className="gv-ad-version" key={account.id}>
      <summary>{account.display_name} · {account.email} <Badge lang={lang} value={account.status}/></summary>
      <p>{phrase(lang,"Dernière activité","Last activity")} {date(account.last_activity,lang)} · {phrase(lang,"Expiration de l’invitation","Invitation expiry")} {date(account.invitation_expires,lang)}</p>
      <ul>{account.assignments.map((grant)=><li key={grant.id}><strong>{label(lang,grant.bundle)}</strong> · {grant.agency_id?title(options.find((option)=>option.id===grant.agency_id)?.draft??{},lang):phrase(lang,"Toute agence","All agencies")}
        {grant.itinerary_id&&" · "+title(options.find((option)=>option.id===grant.itinerary_id)?.draft??{},lang)}
        <small> · {bundles[grant.bundle].join(", ")}</small>
        {account.id!==actor.id&&grant.bundle!=="technical"&&(grant.bundle!=="corporate"||tech)&&
          <Form lang={lang} area="users" record={account} operation="remove-grant"><input type="hidden" name="grant" value={grant.id}/><Submit secondary>{phrase(lang,"Retirer l’accès","Remove access")}</Submit></Form>}
      </li>)}</ul>
      {account.id!==actor.id&&!account.assignments.some((grant)=>grant.bundle==="technical"||grant.bundle==="corporate"&&!tech)&&<>
        <Form lang={lang} area="users" record={account} operation="grant">
          <div className="gv-ad-grid"><label>{phrase(lang,"Responsabilité","Responsibility")}<select name="bundle">{Object.keys(bundles).filter((bundle)=>bundle!=="technical"&&(bundle!=="corporate"||tech)).map((bundle)=><option value={bundle} key={bundle}>{label(lang,bundle)}</option>)}</select></label>
          <label>{phrase(lang,"Agence","Agency")}<ScopeField lang={lang} options={options} kind="agencies" name="agency"/></label>
          <label>{phrase(lang,"Itinéraire","Itinerary")}<ScopeField lang={lang} options={options} kind="itineraries" name="itinerary"/></label></div>
          <Submit secondary>{phrase(lang,"Attribuer","Grant permission")}</Submit>
        </Form>
        <Form lang={lang} area="users" record={account}><div className="gv-ad-operation">
          {(account.status==="active"?["suspend","invalidate","revoke"]:account.status==="revoked"?["reinvite"]:["reinvite","revoke"]).map((op)=><Submit key={op} name="op" value={op} secondary>{label(lang,op)}</Submit>)}
        </div></Form>
      </>}
    </details>)}
    {!accounts.length&&<p>{blank(lang)}</p>}<Pager lang={lang} query={query} more={accounts.length>20}/></section>
  </>;
}

export async function MediaLibrary({lang,actor,query}:{lang:Lang;actor:Actor;query:Query}) {
  const [rows,options]=await Promise.all([listMedia(actor,query.page),lookupOptions(actor)]);
  return <>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Ajouter des photos","Add photos")}</h2>
      <Form lang={lang} area="media" operation="upload">
        <label>{phrase(lang,"Agence propriétaire","Owning agency")}<ScopeField lang={lang} options={options} kind="agencies" name="agency"/></label>
        <label>{phrase(lang,"Photos JPEG, PNG ou WebP (10 maximum, 3,5 Mo au total)","JPEG, PNG or WebP photos (up to 10, 3.5 MB total)")}<input name="images" type="file" accept="image/jpeg,image/png,image/webp" multiple required/></label>
        <Submit>{phrase(lang,"Importer","Upload")}</Submit>
      </Form>
    </section>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Photos disponibles","Available photos")}</h2><div className="gv-ad-media">{rows.slice(0,20).map((photo)=><article key={photo.id}>
      {!photo.archived_at&&<Image src={photo.thumb_url+(photo.url.startsWith("/api/")?"&preview=1":"")} alt={photo.url.startsWith("/api/")?photo.id.slice(0,8):photo.url} width={280} height={160} unoptimized/>}
      <code>{photo.id}</code>
      <Form lang={lang} area="media" record={photo} operation={photo.archived_at?"restore":"archive"}><Submit secondary>{label(lang,photo.archived_at?"restore":"archive")}</Submit></Form>
    </article>)}</div><Pager lang={lang} query={query} more={rows.length>20}/></section>
  </>;
}

const CategorySelect=({lang,current}:{lang:Lang;current?:string})=><select name="category" defaultValue={current}>{Object.entries(categories).map(([value,term])=><option key={value} value={value}>{term[lang==="fr"?0:1]}</option>)}</select>;
function ItemFields({lang,note,category,found}:{lang:Lang;note?:Record<string,string>|null;category?:string;found?:string}) {
  return <div className="gv-ad-grid"><label>{phrase(lang,"Catégorie","Category")}<CategorySelect lang={lang} current={category}/></label>
    <label>{phrase(lang,"Date de découverte","Date found")}<input name="found" type="date" defaultValue={found} required/></label>
    <label>{phrase(lang,"Lieu de découverte","Location found")}<input name="location" maxLength={200} defaultValue={note?.location} required/></label>
    <label>{phrase(lang,"Titulaire (minimum nécessaire)","Holder (minimum necessary)")}<input name="holder" maxLength={160} defaultValue={note?.holder}/></label>
    <label>{phrase(lang,"Identifiant exact pour le rapprochement","Exact identifier for matching")}<input name="identifier" maxLength={80} autoComplete="off"/></label>
    <label>{phrase(lang,"Référence de voyage si connue","Journey reference if known")}<input name="journey" maxLength={100} defaultValue={note?.journey}/></label>
    <label className="gv-ad-wide">{phrase(lang,"Notes internes","Internal notes")}<textarea name="notes" maxLength={2200} defaultValue={note?.notes}/></label>
  </div>;
}
export async function Recovery({lang,actor,query,mode,record}:{lang:Lang;actor:Actor;query:Query;mode?:string;record?:string}) {
  if (record&&(mode==="item"||mode==="claim")) {
    const {record:item,notes,evidence,messages}=await recoveryDetails(actor,record,mode);
    const options=await lookupOptions(actor);
    return <section className="gv-ad-panel"><h2>{item.reference}</h2>
      <p>{categories[item.category][lang==="fr"?0:1]} · <Badge lang={lang} value={"custody" in item?item.custody:item.state}/></p>
      {notes&&<dl className="gv-ad-private">{Object.entries(notes).filter(([,value])=>value).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
      {"custody" in item?<><details><summary>{phrase(lang,"Corriger les informations","Correct details")}</summary>
        <Form lang={lang} area="recovery" record={item} operation="correct"><ItemFields lang={lang} note={notes} category={item.category} found={item.found_on}/><Submit>{label(lang,"correct")}</Submit></Form></details>
        <Form lang={lang} area="recovery" record={item}><div className="gv-ad-operation">
          {["verify","close","return","dispose"].map((operation)=><Submit key={operation} name="op" value={operation} secondary>{label(lang,operation)}</Submit>)}
          <label><input type="checkbox" name="confirm"/>{phrase(lang,"Je confirme la remise physique ou l’élimination autorisée.","I confirm the physical handover or authorized disposal.")}</label>
        </div></Form>
        {hasCapability(actor,"discover",item)&&<Form lang={lang} area="recovery" record={item} operation={item.legal_hold?"release-hold":"hold"}><Submit secondary>{label(lang,item.legal_hold?"release-hold":"hold")}</Submit></Form>}
        <Form lang={lang} area="recovery" record={item} operation="transfer"><label>{phrase(lang,"Agence destinataire","Receiving agency")}<ScopeField lang={lang} options={options} kind="agencies" name="destination" required/></label><Submit secondary>{label(lang,"transfer")}</Submit></Form>
        <Form lang={lang} area="recovery" record={item} operation="evidence"><label>{phrase(lang,"Justificatif privé (JPEG ou PNG, 2 Mo)","Private evidence (JPEG or PNG, 2 MB)")}<input type="file" name="file" accept="image/jpeg,image/png" required/></label><Submit secondary>{phrase(lang,"Charger le justificatif","Upload evidence")}</Submit></Form>
        <ul>{evidence.map((file)=><li key={file.id}><a href={`/api/platform/evidence/${file.id}`}>{phrase(lang,"Télécharger le justificatif","Download private evidence")}</a></li>)}</ul>
      </>:<>
        {notes&&["pending","review","verified"].includes(item.state)&&<><Form lang={lang} area="claims" record={item}>
          {!item.item_id&&<label>{phrase(lang,"Identifiant de l’objet après vérification","Item identifier after verification")}<input name="item" maxLength={36}/></label>}
          <label><input name="confirm" type="checkbox"/>{phrase(lang,"J’ai vérifié la preuve de propriété en personne.","I verified proof of ownership in person.")}</label>
          <div className="gv-ad-operation">{["assign","verify","reject"].map((op)=><Submit name="op" value={op} key={op} secondary>{label(lang,op)}</Submit>)}</div>
        </Form>
        <Form lang={lang} area="claims" record={item} operation="reply"><label>{phrase(lang,"Réponse validée consignée","Record an approved response")}<textarea name="message" rows={4} required/></label><Submit>{label(lang,"reply")}</Submit></Form></>}
        {notes&&!item.item_id&&hasCapability(actor,"discover",item)&&<Form lang={lang} area="claims" record={item} operation={item.legal_hold?"release-hold":"hold"}><Submit secondary>{label(lang,item.legal_hold?"release-hold":"hold")}</Submit></Form>}
        {messages.map((message,i)=><p key={i}>{date(message.date,lang)} · {message.text}</p>)}
      </>}
    </section>;
  }
  const [rows,options]=await Promise.all([recoveryLists(actor,query.page,query.q),lookupOptions(actor)]);
  return <>
    {hasCapability(actor,"discover",globalScope)&&<section className="gv-ad-panel"><details><summary>{phrase(lang,"Recherche exacte autorisée","Authorized exact search")}</summary>
      <Form lang={lang} area="recovery" operation="lookup">
        <div className="gv-ad-grid"><label>{phrase(lang,"Catégorie","Category")}<CategorySelect lang={lang}/></label>
        <label>{phrase(lang,"Identifiant exact","Exact identifier")}<input name="identifier" autoComplete="off" maxLength={80} required/></label>
        <label>{phrase(lang,"Motif","Purpose")}<select name="reason">
          <option value="claim">{phrase(lang,"Demande de restitution","Recovery request")}</option>
          <option value="custody">{phrase(lang,"Rapprochement de garde","Custody reconciliation")}</option>
          <option value="privacy">{phrase(lang,"Exercice des droits","Data-subject request")}</option>
        </select></label></div><Submit>{phrase(lang,"Rechercher","Search")}</Submit>
      </Form></details></section>}
    <section className="gv-ad-panel"><details><summary>{phrase(lang,"Enregistrer un objet trouvé","Register a found item")}</summary>
      <Form lang={lang} area="recovery" operation="register"><div className="gv-ad-grid">
        <label>{phrase(lang,"Agence dépositaire","Custody agency")}<ScopeField lang={lang} options={options} kind="agencies" name="agency" required/></label>
        <label>{phrase(lang,"Itinéraire si connu","Itinerary if known")}<ScopeField lang={lang} options={options} kind="itineraries" name="itinerary"/></label></div>
        <ItemFields lang={lang}/><Submit>{label(lang,"register")}</Submit></Form>
    </details></section>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Registre","Registry")}</h2><Filter lang={lang} query={query}/>
      <ul className="gv-ad-list">{rows.items.slice(0,20).map((item)=><li key={item.id}>
        <Link href={`/${lang}/admin/recovery/item/${item.id}`}><strong>{item.reference}</strong><Badge lang={lang} value={item.custody}/></Link>
        {item.pending_agency_id&&hasCapability(actor,"recovery",{agency_id:item.pending_agency_id,itinerary_id:item.itinerary_id})&&
          <Form lang={lang} area="recovery" record={item} operation="receive"><Submit secondary>{label(lang,"receive")}</Submit></Form>}
      </li>)}</ul>{!rows.items.length&&<p>{blank(lang)}</p>}
    </section>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Demandes","Claims")}</h2>
      <LinkRows lang={lang} rows={rows.claims.slice(0,20).map((claim)=>({key:claim.id,label:claim.reference,href:`/${lang}/admin/recovery/claim/${claim.id}`,state:claim.state}))}/>
      <Pager lang={lang} query={query} more={Math.max(rows.items.length,rows.claims.length)>20}/>
    </section>
  </>;
}

export async function Inbox({lang,actor,query,record}:{lang:Lang;actor:Actor;query:Query;record?:string}) {
  if (record) {
    const {record:item,data,messages}=await enquiryDetail(actor,record);
    const options=await lookupOptions(actor);
    return <section className="gv-ad-panel"><h2>{item.reference}</h2><p><Badge lang={lang} value={item.state}/></p>
      {data&&<dl className="gv-ad-private">{Object.entries(data).map(([key,value])=><div key={key}><dt>{key}</dt><dd>{value}</dd></div>)}</dl>}
      {data&&<><Form lang={lang} area="inbox" record={item}><div className="gv-ad-operation">
        {["assign","review","resolved","spam"].map((op)=><Submit name="op" value={op} key={op} secondary>{label(lang,op)}</Submit>)}
      </div></Form>
      <Form lang={lang} area="inbox" record={item} operation="dispatch"><label>{phrase(lang,"Agence destinataire","Assigned agency")}<ScopeField lang={lang} options={options} kind="agencies" name="agency" required/></label><Submit secondary>{label(lang,"dispatch")}</Submit></Form>
      <Form lang={lang} area="inbox" record={item} operation="note"><label>{phrase(lang,"Note interne ou réponse consignée","Internal note or recorded response")}<textarea name="message" rows={4} required/></label><Submit>{label(lang,"note")}</Submit></Form>
      {hasCapability(actor,"users",globalScope)&&<Form lang={lang} area="inbox" record={item} operation={item.legal_hold?"release-hold":"hold"}><Submit secondary>{label(lang,item.legal_hold?"release-hold":"hold")}</Submit></Form>}</>}
      {messages.map((message,index)=><p key={index}>{date(message.date,lang)} · {message.text}</p>)}
    </section>;
  }
  const rows=await enquiryList(actor,query.page,query.q);
  return <section className="gv-ad-panel"><Filter lang={lang} query={query}/>
    <LinkRows lang={lang} rows={rows.slice(0,20).map((item)=>({key:item.id,label:item.reference,meta:label(lang,item.category),href:`/${lang}/admin/inbox/${item.id}`,state:item.state}))}/>
    <Pager lang={lang} query={query} more={rows.length>20}/>
  </section>;
}

export async function History({lang,actor,query}:{lang:Lang;actor:Actor;query:Query}) {
  const grants=actor.assignments.filter((grant)=>hasCapability({...actor,assignments:[grant]},"audit",grant));
  const rows=(await database().query<{id:string;action:string;happened_at:Date;subject:string}>(`
    SELECT id,action,happened_at,subject FROM gv.audit a WHERE EXISTS (
      SELECT 1 FROM jsonb_to_recordset($1::jsonb) g(agency_id uuid,itinerary_id uuid)
      WHERE (g.agency_id IS NULL OR g.agency_id=a.agency_id) AND (g.itinerary_id IS NULL OR g.itinerary_id=a.itinerary_id))
    ORDER BY id DESC LIMIT 21 OFFSET $2`,[JSON.stringify(grants),(query.page-1)*20])).rows;
  return <section className="gv-ad-panel"><ul className="gv-ad-log">{rows.slice(0,20).map((entry)=><li key={entry.id}><strong>{entry.action}</strong><span>{date(entry.happened_at,lang)}</span><code>{entry.subject??"—"}</code></li>)}</ul>
    {!rows.length&&<p>{blank(lang)}</p>}<Pager lang={lang} query={query} more={rows.length>20}/></section>;
}

export async function Settings({lang}:{lang:Lang}) {
  const dbOk=await database().query("SELECT to_regclass('gv.content') IS NOT NULL ready").then((result)=>result.rows[0].ready===true).catch(()=>false);
  return <>
    <section className="gv-ad-panel"><h2>{phrase(lang,"État de la configuration","Configuration readiness")}</h2>
      <p>{phrase(lang,"Les indicateurs vérifient la configuration. La vérification des livraisons et des fournisseurs est distincte.","Indicators check configuration. Delivery and provider verification are separate.")}</p>
      <ul className="gv-ad-log">{[...configured(),["PostgreSQL schema",dbOk] as const].map(([name,ok])=><li key={name}><code>{name}</code><span>{ok?phrase(lang,"Configuré","Configured"):phrase(lang,"À configurer","Needs setup")}</span></li>)}</ul>
    </section>
    <section className="gv-ad-panel"><h2>{phrase(lang,"Règles de publication","Publishing rules")}</h2>
      <Form lang={lang} area="settings" operation="policy"><label>{phrase(lang,"Module","Module")}<select name="module">{Object.entries(modules).map(([module,name])=><option key={module} value={module}>{name[lang==="fr"?0:1]}</option>)}</select></label>
        <label><input type="checkbox" name="required" defaultChecked/>{phrase(lang,"Revue obligatoire","Require review")}</label>
        <Submit>{phrase(lang,"Enregistrer la règle","Save rule")}</Submit>
      </Form>
    </section>
  </>;
}

export function safeAdminId(value:string|undefined){return value?id(value):undefined;}
