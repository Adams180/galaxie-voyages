import type {MetadataRoute} from "next";
import { publicRecords } from "@/lib/platform/catalog";
export const dynamic="force-dynamic";

export default async function sitemap():Promise<MetadataRoute.Sitemap> {
  const host="https://www.galaxievoyages.cm";
  const urls=["","destinations","agencies","services","fleet","gallery","news","about","contact","lost-found","recovery-privacy","careers","legal"];
  for (const section of ["itineraries","agencies","pages"] as const) {
    for (const record of await publicRecords(section)) {
      if (section==="pages"&&["home-hero","home-intro","about"].includes(record.slug)) continue;
      urls.push(`${section==="itineraries"?"destinations":section}/${record.slug}`);
    }
  }
  return urls.flatMap((path)=>["fr","en"].map((lang)=>({
    url:`${host}/${lang}${path?"/"+path:""}`,
    alternates:{languages:{fr:`${host}/fr${path?"/"+path:""}`,en:`${host}/en${path?"/"+path:""}`}},
  })));
}
