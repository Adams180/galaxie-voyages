import Link from "next/link";
import Image from "next/image";
import {notFound} from "next/navigation";
import {publicRecords} from "@/lib/platform/catalog";
import {imageFor,list,siteRoutes,tel,text,wa} from "@/lib/platform/public-site";
import {PublishedNotices} from "@/components/ManagedSections";
export const dynamic="force-dynamic";
export async function generateMetadata({params}:PageProps<"/[lang]/agencies/[slug]">) {
  const {lang,slug}=await params;
  if (lang!=="fr"&&lang!=="en") return {};
  const row=(await publicRecords("agencies")).find((entry)=>entry.slug===slug);
  return row?{title:text(row.data,"Title",lang),description:text(row.data,"Meta",lang),alternates:{canonical:`/${lang}/agencies/${slug}`,languages:{fr:`/fr/agencies/${slug}`,en:`/en/agencies/${slug}`}}}:{};
}
export default async function Agency({params}:PageProps<"/[lang]/agencies/[slug]">) {
  const {lang,slug}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  const row=(await publicRecords("agencies")).find((entry)=>entry.slug===slug);
  if (!row) notFound();
  const photo=await imageFor(row);
  const routes=(await siteRoutes()).filter((route)=>route.agencyIds?.includes(row.id));
  return <><article className="mx-auto max-w-4xl px-4 pt-32 pb-12">
    <Link className="text-accent underline" href={`/${lang}/agencies`}>← {lang==="fr"?"Agences":"Agencies"}</Link>
    <h1 className="mt-3 text-4xl font-black">{text(row.data,"Title",lang)}</h1>
    <p className="my-3">{row.data.address}</p>
    {photo&&<Image src={photo} alt={text(row.data,"Title",lang)} width={800} height={450} unoptimized={photo.startsWith("/api/")}/>}
    <p className="whitespace-pre-line text-muted">{text(row.data,"Body",lang)}</p>
    <dl className="mt-6 grid gap-4 sm:grid-cols-2">
      {[[lang==="fr"?"Téléphones voyageurs":"Passenger phones","phones"],[lang==="fr"?"Messagerie":"Courier service","courier"]].map(([title,key])=>
        list(row.data[key]).length>0&&<div key={key}><dt className="font-semibold">{title}</dt>{list(row.data[key]).map((number)=><dd key={number}><a href={tel(number)} className="text-accent underline">{number}</a></dd>)}</div>)}
      {[[lang==="fr"?"Horaires":"Opening hours","hours"],[lang==="fr"?"Horaires exceptionnels":"Special hours","specialHours"],[lang==="fr"?"Services":"Services","available"]].map(([title,key])=>
        list(row.data[key]).length>0&&<div key={key}><dt className="font-semibold">{title}</dt>{list(row.data[key]).map((value)=><dd key={value}>{value}</dd>)}</div>)}
      {row.data.whatsapp&&<div><dt>WhatsApp</dt><dd><a className="text-accent underline" href={wa(String(row.data.whatsapp))}>{row.data.whatsapp}</a></dd></div>}
      {typeof row.data.email==="string"&&/^[^\s@<>]+@[^\s@<>]+$/.test(row.data.email)&&<div><dt>Email</dt><dd><a className="text-accent underline" href={`mailto:${row.data.email}`}>{row.data.email}</a></dd></div>}
    </dl>
    <p className="mt-4 whitespace-pre-line">{text(row.data,"Access",lang)}</p>
    {routes.length>0&&<ul className="mt-6">{routes.map((route)=><li key={route.code}><Link className="text-accent underline" href={`/${lang}/destinations/${route.slug}`}>{route.a} {route.bidirectional?"⇄":"→"} {route.b}</Link></li>)}</ul>}
  </article><PublishedNotices lang={lang} agency={row.id}/></>;
}
