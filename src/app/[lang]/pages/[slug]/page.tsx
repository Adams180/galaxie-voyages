import { notFound } from "next/navigation";
import { publicRecords } from "@/lib/platform/catalog";
import { text } from "@/lib/platform/public-site";
import ManagedSections from "@/components/ManagedSections";
export const dynamic="force-dynamic";
export async function generateMetadata({params}:PageProps<"/[lang]/pages/[slug]">) {
  const {lang,slug}=await params;
  if (lang!=="fr"&&lang!=="en") return {};
  const row=(await publicRecords("pages")).find((entry)=>entry.slug===slug);
  return row?{title:text(row.data,"Title",lang),description:text(row.data,"Meta",lang),alternates:{canonical:`/${lang}/pages/${slug}`,languages:{fr:`/fr/pages/${slug}`,en:`/en/pages/${slug}`}}}:{};
}
export default async function Page({params}:PageProps<"/[lang]/pages/[slug]">) {
  const {lang,slug}=await params;
  if (lang!=="fr"&&lang!=="en"||!(await publicRecords("pages")).some((row)=>row.slug===slug)) notFound();
  return <div className="pb-16 pt-24"><ManagedSections lang={lang} module="pages" filter={slug}/></div>;
}
