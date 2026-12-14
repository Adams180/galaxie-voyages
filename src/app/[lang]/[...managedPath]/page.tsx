import { notFound, permanentRedirect } from "next/navigation";
import { siteNavigation } from "@/lib/platform/public-site";
export const dynamic="force-dynamic";
export default async function Redirect({params}:PageProps<"/[lang]/[...managedPath]">) {
  const {lang,managedPath}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  const pathname=`/${lang}/${managedPath.join("/")}`;
  const row=(await siteNavigation(lang)).find((entry)=>entry.formerPath===pathname);
  if (!row||row.href===pathname||!row.href.startsWith(`/${lang}/`)||
    (await siteNavigation(lang)).some((entry)=>entry.formerPath===row.href)) notFound();
  permanentRedirect(row.href);
}
