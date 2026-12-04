"use client";

import { useRef,useState } from "react";

export default function LostFoundForm({lang,routes,types}:{lang:"fr"|"en";routes:{id:string;name:string}[];types:[string,string][]}) {
  const t=(fr:string,en:string)=>lang==="fr"?fr:en;
  const [status,setStatus]=useState("");
  const [busy,setBusy]=useState(false);
  const attempt=useRef({body:"",id:""});
  async function submit(event:React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data=new FormData(event.currentTarget);
    const values={...Object.fromEntries(data),consent:data.get("consent")==="on"};
    const body=JSON.stringify(values);
    if (body!==attempt.current.body) attempt.current={body,id:crypto.randomUUID()};
    setBusy(true);
    setStatus("");
    try {
      const response=await fetch("/api/platform/claims",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify({...values,requestId:attempt.current.id})});
      const result=await response.json();
      setStatus(response.ok&&result.received?result.reference:response.status===429?"limited":"error");
    } catch {setStatus("error");}
    finally {setBusy(false);}
  }
  const label="grid gap-1 text-sm font-semibold";
  const field="rounded-lg border border-line bg-page p-2.5 font-normal focus-visible:outline-2 focus-visible:outline-accent";
  if (status.startsWith("GVR-")) return <div role="status" className="rounded-xl border border-line bg-surface p-6"><strong>{t("Demande enregistrée","Request received")}</strong>
    <p className="mt-2">{t("Conservez la référence à communiquer à l’équipe pour le suivi. Une preuve de propriété sera demandée.","Keep this reference when contacting the team. You will be asked to verify ownership.")} <strong>{status}</strong></p>
  </div>;
  return <form onSubmit={submit} className="grid gap-4 rounded-2xl border border-line bg-surface p-5 sm:grid-cols-2">
    <label className={label}>{t("Type d’objet ou de document","Item or document type")}<select name="category" className={field} required>{types.map(([id,name])=><option value={id} key={id}>{name}</option>)}</select></label>
    <label className={label}>{t("Itinéraire, si connu","Itinerary, if known")}<select name="itinerary" className={field}><option value="">{t("Non renseigné","Unknown")}</option>{routes.map((route)=><option value={route.id} key={route.id}>{route.name}</option>)}</select></label>
    <label className={label}>{t("Votre nom","Your name")}<input name="applicant" className={field} autoComplete="name" maxLength={150} required/></label>
    <label className={label}>{t("Courriel ou téléphone","Email or telephone")}<input name="contact" className={field} maxLength={200} required/></label>
    <label className={label}>{t("Référence de l’objet, si connue","Item reference, if known")}<input name="reference" className={field} maxLength={32}/></label>
    <label className={label}>{t("Identifiant exact, si nécessaire","Exact identifier, if necessary")}<input name="identifier" className={field} maxLength={80} autoComplete="off"/></label>
    <label className={label+" sm:col-span-2"}>{t("Description et circonstances de la perte","Description and circumstances of loss")}<textarea name="description" className={field} rows={4} maxLength={900}/></label>
    <label className="flex gap-2 text-sm sm:col-span-2"><input name="consent" type="checkbox" required/>{t("J’autorise le traitement de cette demande de restitution.","I agree to processing for this recovery request.")}</label>
    <button disabled={busy} className="justify-self-start rounded-full bg-gold-400 px-5 py-2.5 font-semibold text-navy-900">{busy?t("Envoi en cours…","Submitting…"):t("Envoyer la demande","Send request")}</button>
    {status&&<p className="text-sm text-accent sm:col-span-2" role="alert">{status==="limited"?t("Trop de demandes. Réessayez plus tard.","Too many requests. Please try again later."):t("La demande n’a pas été enregistrée. Vérifiez les champs ou contactez l’agence.","The request was not recorded. Check the fields or contact the agency.")}</p>}
  </form>;
}
