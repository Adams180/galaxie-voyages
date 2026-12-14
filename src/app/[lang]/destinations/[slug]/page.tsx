import Link from "next/link";
import Image from "next/image";
import {notFound} from "next/navigation";
import {publicRecords} from "@/lib/platform/catalog";
import {imageFor,list,text,tel,unexpired} from "@/lib/platform/public-site";
import {PublishedNotices} from "@/components/ManagedSections";
export const dynamic="force-dynamic";
export async function generateMetadata({params}:PageProps<"/[lang]/destinations/[slug]">) {
  const {lang,slug}=await params;
  if (lang!=="fr"&&lang!=="en") return {};
  const row=(await publicRecords("itineraries")).find((entry)=>entry.slug===slug);
  return row?{title:text(row.data,"Title",lang),description:text(row.data,"Meta",lang),alternates:{canonical:`/${lang}/destinations/${slug}`,languages:{fr:`/fr/destinations/${slug}`,en:`/en/destinations/${slug}`}}}:{};
}
export default async function Route({params}:PageProps<"/[lang]/destinations/[slug]">) {
  const {lang,slug}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  const row=(await publicRecords("itineraries")).find((entry)=>entry.slug===slug);
  if (!row) notFound();
  const {data}=row;
  const t=(fr:string,en:string)=>lang==="fr"?fr:en;
  const photo=await imageFor(row);
  const agencies=(await publicRecords("agencies")).filter((agency)=>[data.originAgency,data.destinationAgency].includes(agency.id));
  const times=list(data.departures);
  return <>
    <article className="mx-auto max-w-4xl px-4 pt-32 pb-12">
      <Link className="text-accent underline" href={`/${lang}/destinations`}>← {t("Destinations","Destinations")}</Link>
      <h1 className="mt-3 text-4xl font-black">{data.origin} {data.bidirectional?"⇄":"→"} {data.destination}</h1>
      {photo&&<Image src={photo} alt={text(data,"Title",lang)} width={800} height={450} unoptimized={photo.startsWith("/api/")}/>}
      <p className="my-4 whitespace-pre-line text-muted">{text(data,"Body",lang)}</p>
      {data.suspended?<p role="status">{t("Service temporairement suspendu","Service temporarily suspended")}</p>:times.length?<p>{t("Départs","Departures")} · {times.join(" · ")}</p>:<p>{t("Horaires indisponibles","Timetable unavailable")}</p>}
      {unexpired(data.exceptionEnd)&&<p className="my-3 whitespace-pre-line">{text(data,"Exception",lang)}</p>}
      <dl className="mt-5 grid gap-4 sm:grid-cols-2">
        {data.hours&&<div><dt>{t("Durée estimée","Estimated duration")}</dt><dd>{data.hours} h</dd></div>}
        {data.km&&<div><dt>{t("Distance vérifiée","Verified distance")}</dt><dd>{data.km} km</dd></div>}
        {data.fare&&<div><dt>{t("Tarif indicatif","Informational fare")}</dt><dd>{data.fare}</dd></div>}
        {[[t("Jours d’exploitation","Operating days"),"days"],[t("Arrêts","Stops"),"stops"],[t("Classes","Service classes"),"classes"],[t("Services voyageurs","Passenger services"),"passengerServices"]].map(([title,key])=>
          list(data[key]).length>0&&<div key={key}><dt>{title}</dt><dd>{list(data[key]).join(" · ")}</dd></div>)}
      </dl>
      <p className="my-4 whitespace-pre-line">{text(data,"Instructions",lang)}</p>
      {agencies.length?agencies.map((agency)=><div key={agency.id} className="mb-2"><Link className="text-accent underline" href={`/${lang}/agencies/${agency.slug}`}>{text(agency.data,"Title",lang)}</Link>
        {list(agency.data.phones).map((phone)=><a className="ml-3 text-accent underline" href={tel(phone)} key={phone}>{phone}</a>)}</div>):<Link className="text-accent underline" href={`/${lang}/contact`}>{t("Contacter une agence","Contact an agency")}</Link>}
    </article>
    <PublishedNotices lang={lang} itinerary={row.id}/>
  </>;
}
