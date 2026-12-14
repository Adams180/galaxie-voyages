import Link from "next/link";
import {notFound} from "next/navigation";
import { catalogEnabled,publicRecords } from "@/lib/platform/catalog";
import { siteContact,text,tel } from "@/lib/platform/public-site";
export const dynamic="force-dynamic";
export default async function Agencies({params}:PageProps<"/[lang]/agencies">) {
  const {lang}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  const rows=await publicRecords("agencies");
  const contact=await siteContact();
  return <section className="mx-auto max-w-6xl px-4 pb-20 pt-32 sm:px-6">
    <h1 className="text-4xl font-bold">{lang==="fr"?"Agences":"Agencies"}</h1>
    <div className="mt-6 grid gap-4 sm:grid-cols-2">
      {catalogEnabled()?rows.map((row)=><Link key={row.id} href={`/${lang}/agencies/${row.slug}`} className="rounded-2xl border border-line bg-surface p-5 hover:border-accent"><h2 className="text-xl font-bold">{text(row.data,"Title",lang)}</h2><p className="mt-2 text-muted">{row.data.address}</p></Link>):
        contact.agencies.map((agency)=><article key={agency.city} className="rounded-2xl border border-line bg-surface p-5"><h2 className="text-xl font-bold">{agency.city}</h2><p>{agency.area}</p>
          {agency.phones.map((number)=><a key={number.number} href={tel(number.number)} className="mr-3 inline-flex text-accent underline">{number.number}</a>)}</article>)}
    </div>
  </section>;
}
