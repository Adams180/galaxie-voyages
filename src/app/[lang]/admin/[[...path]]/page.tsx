import type { Metadata } from "next";
import Link from "next/link";
import Image from "next/image";
import { notFound, redirect } from "next/navigation";
import { authConfigured, currentActor } from "@/lib/auth";
import { hasCapability, globalScope, type Actor } from "@/lib/platform/permissions";
import { kind, modules } from "@/lib/platform/catalog-model";
import { PlatformError } from "@/lib/platform/db";
import { requestSignInAction, signOutAction } from "../../newsroom/actions";
import { Accounts, Catalog, Dashboard, History, Inbox, MediaLibrary, Preview, Recovery, Settings, phrase, type Lang } from "../admin-views";
import { Submit } from "@/components/admin/AdminForm";
import "../admin.css";

export const metadata:Metadata={ title:"Galaxie Voyages · Administration",robots:{index:false,follow:false},referrer:"no-referrer" };
export const dynamic="force-dynamic";

const dictionary:Record<string,readonly [string,string]>={
  home:["Tableau de bord","Dashboard"], newsroom:["Actualités","Newsroom"], moderation:["Commentaires","Comments"],
  recovery:["Objets et documents retrouvés","Lost and Found"], media:["Médiathèque","Media library"], inbox:["Messages et demandes","Messages and requests"],
  users:["Utilisateurs","Users"], history:["Historique","History"], settings:["Paramètres","Settings"], help:["Aide","Help"],
  ...modules,
};
const errors:Record<string,[string,string]>={
  saved:["Modification enregistrée.","Changes saved."], duplicate:["Enregistré. Un dossier similaire doit être vérifié.","Saved. Review a potentially matching record."],
  reauthenticate:["Reconnectez-vous pour confirmer cette opération.","Sign out and sign back in to confirm this action."],
  denied:["Votre accès ne permet pas cette opération.","Your access does not allow this action."],
  missing:["Ce dossier est indisponible.","This record is unavailable."],
  conflict:["La fiche a changé ou existe déjà. Vérifiez son état avant de recommencer.","The record changed or already exists. Review its current state before retrying."],
  unavailable:["Service temporairement indisponible. Vérifiez vos données avant de réessayer.","Service temporarily unavailable. Review your changes before retrying."],
  invalid:["Vérifiez les champs et l’état de ce dossier.","Check the fields and the record’s current status."],
  dependency:["Le contrôle externe n’a pas abouti. Le fichier ou le message n’a pas été accepté.","The external check failed. The file or message was not accepted."],
};

function links(actor:Actor,lang:Lang) {
  const read=["read","edit","publish","review"] as const;
  const content=read.some((permission)=>hasCapability(actor,permission));
  const rows=["home",
    ...(hasCapability(actor,"news",globalScope)?["newsroom"]:[]), ...(hasCapability(actor,"moderate",globalScope)?["moderation"]:[]),
    ...(hasCapability(actor,"recovery")?["recovery"]:[]), ...(content?["itineraries","agencies","gallery","services","pages","notices","fleet","careers","legal","navigation"]:[]),
    ...(hasCapability(actor,"media")?["media"]:[]), ...(hasCapability(actor,"enquiries")?["inbox"]:[]),
    ...(hasCapability(actor,"users",globalScope)?["users"]:[]), ...(hasCapability(actor,"audit")?["history"]:[]),
    ...(hasCapability(actor,"infrastructure",globalScope)?["settings"]:[]),"help",
  ];
  return rows.map((key)=>({key,href:key==="newsroom"?`/${lang}/newsroom`:key==="moderation"?`/${lang}/newsroom/comments`:`/${lang}/admin${key==="home"?"":"/"+key}`,text:phrase(lang,...dictionary[key])}));
}

function SignIn({lang,sent}:{lang:Lang;sent:boolean}) {
  return <div className="gv-admin gv-ad-auth">
    <div className="gv-ad-auth-cover"><Image src="/vehicles/fleet-lineup-day.jpg" alt="" fill priority sizes="(min-width: 900px) 50vw, 100vw" className="object-cover"/>
      <div><p>Galaxie Voyages</p><h1>{phrase(lang,"Espace administratif","Administration workspace")}</h1></div>
    </div>
    <section className="gv-ad-auth-body">
      <Link href={`/${lang}`}>← {phrase(lang,"Site public","Public website")}</Link>
      <div><h2>{phrase(lang,"Connexion","Sign in")}</h2><p>{phrase(lang,"Accédez à votre compte avec un lien envoyé par courriel.","Open your account with a link sent by email.")}</p></div>
      {!authConfigured?<p role="status" className="gv-ad-message">{phrase(lang,"La connexion n’est pas configurée. Contactez votre administrateur.","Sign-in is unconfigured. Contact your administrator.")}</p>:
        sent?<p role="status" className="gv-ad-message">{phrase(lang,"Si l’adresse dispose d’un accès, consultez sa boîte de réception pour le lien de connexion.","If the address has access, check its inbox for the sign-in link.")}</p>:
        <form action={requestSignInAction} className="gv-ad-form">
          <input type="hidden" name="lang" value={lang}/><input type="hidden" name="workspace" value="admin"/>
          <label>{phrase(lang,"Adresse courriel","Email address")}<input type="email" name="email" autoComplete="email" maxLength={254} required/></label>
          <Submit>{phrase(lang,"Envoyer le lien","Send sign-in link")}</Submit>
        </form>}
      <Link href={`/${lang==="fr"?"en":"fr"}/admin/signin`} lang={lang==="fr"?"en":"fr"}>{phrase(lang,"English","Français")}</Link>
    </section>
  </div>;
}

function Help({lang}:{lang:Lang}) {
  return <section className="gv-ad-panel gv-ad-help">
    <h2>{phrase(lang,"Utiliser votre espace","Using your workspace")}</h2>
    <dl>
      <div><dt>{phrase(lang,"Publier et corriger","Publish and correct")}</dt><dd>{phrase(lang,"Ouvrez le module, enregistrez le brouillon, prévisualisez les deux langues puis soumettez à la revue si elle est requise. L’ancienne publication reste visible pendant la correction.","Open the module, save a draft, preview both languages and submit for review if required. The previous publication stays visible while you edit.")}</dd></div>
      <div><dt>{phrase(lang,"Itinéraires et contacts","Itineraries and contacts")}</dt><dd>{phrase(lang,"Associez les agences existantes à l’itinéraire. Corrigez un téléphone dans la fiche agence. Laissez les horaires inconnus vides.","Link existing agencies to the itinerary. Update a phone number on the agency record. Leave unknown schedules blank.")}</dd></div>
      <div><dt>{phrase(lang,"Photos","Photos")}</dt><dd>{phrase(lang,"Importez les photos dans la médiathèque, ajoutez-les à un album et renseignez les descriptions avant publication.","Upload photos to the media library, add them to an album and provide descriptions before publishing.")}</dd></div>
      <div><dt>{phrase(lang,"Objets trouvés","Lost property")}</dt><dd>{phrase(lang,"Enregistrez le minimum requis. Vérifiez la preuve de propriété en personne. L’agence destinataire confirme chaque réception.","Record the minimum necessary. Verify proof of ownership in person. The receiving agency confirms each receipt.")}</dd></div>
      <div><dt>{phrase(lang,"Accès et assistance","Access and assistance")}</dt><dd>{phrase(lang,"Demandez un nouveau lien pour récupérer votre connexion. Faites remonter les problèmes d’accès à votre administrateur. Les administrateurs peuvent suspendre un compte et révoquer ses sessions.","Request a fresh link to recover your sign-in. Escalate access problems to your administrator. Administrators can suspend an account and revoke its sessions.")}</dd></div>
    </dl>
  </section>;
}

export default async function Page({params,searchParams}:PageProps<"/[lang]/admin/[[...path]]">) {
  const {lang:raw,path=[]}=await params;
  if (raw!=="fr"&&raw!=="en") notFound();
  const lang:Lang=raw;
  const info=await searchParams;
  const [section="home", second, third, ...more]=path;
  if (section==="signin"&&!second) return <SignIn lang={lang} sent={info.sent==="1"}/>;
  const actor=await currentActor();
  if (!actor) redirect(`/${lang}/admin/signin`);
  const nav=links(actor,lang);
  if (!nav.some((row)=>row.key===section)||more.length) notFound();
  if (section==="newsroom"||section==="moderation") redirect(nav.find((row)=>row.key===section)!.href);
  const query={page:Math.min(500,Math.max(1,Number.parseInt(String(info.page??"1"),10)||1)),q:typeof info.q==="string"?info.q.slice(0,80):"",state:typeof info.state==="string"?info.state.slice(0,20):""};
  const catalogKind=kind(section);
  let view=section==="help"||section==="home"&&!process.env.GV_DATABASE_URL?<Help lang={lang}/>:undefined;
  let status=typeof info.result==="string"?info.result:"";
  try {
    if (catalogKind) view=third==="preview"&&second?await Preview({lang,actor,record:second,module:catalogKind}):await Catalog({lang,actor,module:catalogKind,record:second,query});
    else if (section==="home"&&process.env.GV_DATABASE_URL) view=await Dashboard({lang,actor,query});
    else if (section==="users") view=await Accounts({lang,actor,query});
    else if (section==="media") view=await MediaLibrary({lang,actor,query});
    else if (section==="recovery") view=await Recovery({lang,actor,query,mode:second,record:third});
    else if (section==="inbox") view=await Inbox({lang,actor,query,record:second});
    else if (section==="history") view=await History({lang,actor,query});
    else if (section==="settings") view=await Settings({lang});
  } catch (error) {status=error instanceof PlatformError?error.code:"unavailable";}
  const current=phrase(lang,...dictionary[section]);
  return <div className="gv-admin gv-ad-shell">
    <a href="#gv-ad-main" className="gv-ad-skip">{phrase(lang,"Aller au contenu","Skip to content")}</a>
    <aside>
      <Link href={`/${lang}/admin`} className="gv-ad-brand"><span>G</span><span>Galaxie Voyages<small>{phrase(lang,"Administration","Administration")}</small></span></Link>
      <nav aria-label={phrase(lang,"Modules d’administration","Administration modules")}>{nav.map((row)=><Link key={row.key} href={row.href} aria-current={section===row.key?"page":undefined}>{row.text}</Link>)}</nav>
    </aside>
    <section className="gv-ad-main" id="gv-ad-main">
      <header><div><Link href={`/${lang}`}>{phrase(lang,"Site public","Public website")} ↗</Link><span aria-hidden="true"> / </span><strong>{current}</strong></div>
        <div className="gv-ad-profile"><Link href={`/${lang==="fr"?"en":"fr"}/admin${path.length?"/"+path.join("/"):""}`}>{phrase(lang,"EN","FR")}</Link><span>{actor.name}</span>
          <form action={signOutAction}><input type="hidden" name="lang" value={lang}/><input type="hidden" name="workspace" value="admin"/><button type="submit">{phrase(lang,"Déconnexion","Sign out")}</button></form></div>
      </header>
      <div className={section==="home"?"gv-ad-banner":"gv-ad-heading"}>
        {section==="home"&&<p>{phrase(lang,"Espace Galaxie Voyages","Galaxie Voyages workspace")}</p>}
        <h1>{current}</h1>
      </div>
      {Object.hasOwn(errors,status)&&<p role={status==="saved"||status==="duplicate"?"status":"alert"} className="gv-ad-message">{phrase(lang,...errors[status])}</p>}
      <div className="gv-ad-content">{view}</div>
    </section>
  </div>;
}
