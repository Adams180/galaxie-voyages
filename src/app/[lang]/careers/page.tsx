import {notFound} from "next/navigation";
import ManagedSections from "@/components/ManagedSections";
import {publicRecords} from "@/lib/platform/catalog";
export const dynamic="force-dynamic";
export default async function Careers({params}:PageProps<"/[lang]/careers">) {
  const {lang}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  return <div className="pb-16 pt-28"><h1 className="mx-auto max-w-6xl px-4 text-4xl font-bold">{lang==="fr"?"Carrières":"Careers"}</h1>
    {(await publicRecords("careers")).length?<ManagedSections lang={lang} module="careers"/>:<p className="mx-auto mt-4 max-w-6xl px-4 text-muted">{lang==="fr"?"Aucune annonce publiée.":"No job announcements are published."}</p>}
  </div>;
}
