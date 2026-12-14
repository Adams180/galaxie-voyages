import Link from "next/link";
import {notFound} from "next/navigation";
import ManagedSections from "@/components/ManagedSections";
export const dynamic="force-dynamic";
export default async function Legal({params}:PageProps<"/[lang]/legal">) {
  const {lang}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  return <div className="pb-16 pt-28"><h1 className="mx-auto max-w-6xl px-4 text-4xl font-bold">{lang==="fr"?"Informations légales":"Legal information"}</h1>
    <div className="mx-auto mt-3 max-w-6xl px-4"><Link className="text-accent underline" href={`/${lang}/recovery-privacy`}>{lang==="fr"?"Confidentialité et restitution":"Privacy and recovery"}</Link></div>
    <ManagedSections lang={lang} module="legal"/>
  </div>;
}
