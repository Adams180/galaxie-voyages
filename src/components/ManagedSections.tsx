import Link from "next/link";
import Image from "next/image";
import { publicRecords } from "@/lib/platform/catalog";
import { imageFor,text,list,type LocalLang } from "@/lib/platform/public-site";
import type { Kind } from "@/lib/platform/catalog-model";

export default async function ManagedSections({lang,module,filter}:{lang:LocalLang;module:Kind;filter?:string}) {
  const rows=(await publicRecords(module)).filter((row)=>filter?row.slug===filter:row.slug!=="home-hero");
  if (!rows.length) return null;
  return <section className="mx-auto grid max-w-6xl gap-4 px-4 py-8 sm:grid-cols-2 sm:px-6">
    {await Promise.all(rows.map(async (row)=>{
      const image=await imageFor(row);
      const body=text(row.data,"Body",lang);
      return <article key={row.id} className="overflow-hidden rounded-2xl border border-line bg-surface">
        {image&&<Image src={image} alt={text(row.data,"Title",lang)} width={800} height={450} className="aspect-video w-full object-cover" unoptimized={image.startsWith("/api/")}/>}
        <div className="p-5"><h2 className="text-xl font-bold">{text(row.data,"Title",lang)}</h2>
          {body&&<p className="mt-2 whitespace-pre-line text-muted">{body}</p>}
          {list(row.data.amenities).length>0&&<ul className="mt-2 text-sm text-muted">{list(row.data.amenities).map((value)=><li key={value}>{value}</li>)}</ul>}
          {text(row.data,"Faq",lang)&&<p className="mt-3 whitespace-pre-line text-muted">{text(row.data,"Faq",lang)}</p>}
          {row.data.location&&<p className="mt-3">{row.data.location}</p>}
          {(row.data.link||row.data.apply)&&<Link className="mt-3 inline-flex font-semibold text-accent underline" href={String(row.data.link??row.data.apply)}>{text(row.data,"Cta",lang)||(lang==="fr"?"Voir les détails":"View details")}</Link>}
        </div></article>;
    }))}
  </section>;
}

export async function PublishedNotices({lang,agency,itinerary}:{lang:LocalLang;agency?:string;itinerary?:string}) {
  const rows=(await publicRecords("notices")).filter((row)=>(!row.agency_id||row.agency_id===agency)&&(!row.itinerary_id||row.itinerary_id===itinerary));
  if (!rows.length) return null;
  return <section aria-label={lang==="fr"?"Annonces":"Announcements"} className="mx-auto grid max-w-6xl gap-3 px-4 py-5 sm:px-6">
    {rows.map((row)=><article key={row.id} className={`rounded-xl border bg-surface px-4 py-3 ${row.data.severity==="urgent"?"border-red-500":"border-gold-400"}`}>
      <strong>{text(row.data,"Title",lang)}</strong><p className="whitespace-pre-line text-sm text-muted">{text(row.data,"Body",lang)}</p>
    </article>)}
  </section>;
}
