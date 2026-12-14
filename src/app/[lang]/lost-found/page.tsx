import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { recoveryReady } from "@/lib/platform/config";
import { categories } from "@/lib/platform/recovery";
import { siteRoutes } from "@/lib/platform/public-site";
import LostFoundForm from "@/components/LostFoundForm";

export const dynamic="force-dynamic";
export async function generateMetadata({params}:PageProps<"/[lang]/lost-found">):Promise<Metadata> {
  const {lang}=await params;
  return {title:lang==="fr"?"Objets et documents retrouvés":"Lost and Found",referrer:"no-referrer",
    alternates:{canonical:`/${lang}/lost-found`,languages:{fr:"/fr/lost-found",en:"/en/lost-found"}}};
}
export default async function LostFound({params}:PageProps<"/[lang]/lost-found">) {
  const {lang}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  const t=(fr:string,en:string)=>lang==="fr"?fr:en;
  const routes=(await siteRoutes()).flatMap((route)=>route.id?[{id:route.id,name:`${route.a} → ${route.b}`}]:[]);
  return <section className="mx-auto max-w-3xl px-4 pb-20 pt-32 sm:px-6">
    <h1 className="text-4xl font-black tracking-tight">{t("Objets et documents retrouvés","Lost and Found")}</h1>
    <p className="my-5 max-w-2xl text-muted">{t("Décrivez votre perte pour permettre à notre équipe d’examiner votre demande. Ne joignez pas de photo d’identité. La remise d’un objet se fait après vérification de la propriété.","Describe the loss so our team can review your request. Do not attach an identity photo. Items are returned after ownership is verified.")}</p>
    {recoveryReady()?<LostFoundForm lang={lang} routes={routes} types={Object.entries(categories).map(([key,term])=>[key,term[lang==="fr"?0:1]])}/>:
      <p role="status" className="rounded-xl border border-line bg-surface p-5">{t("Le service de demande en ligne est indisponible. Contactez l’agence pour signaler votre perte.","Online requests are unavailable. Contact the agency to report your loss.")}</p>}
    <div className="mt-5 flex flex-wrap gap-4 text-sm text-accent"><Link href={`/${lang}/contact`} className="underline">{t("Contacter une agence","Contact an agency")}</Link><Link href={`/${lang}/recovery-privacy`} className="underline">{t("Confidentialité et restitution","Privacy and recovery")}</Link></div>
  </section>;
}
