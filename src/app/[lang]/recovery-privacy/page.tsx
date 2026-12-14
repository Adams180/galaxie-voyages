import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
export const metadata:Metadata={referrer:"no-referrer"};
export default async function RecoveryPrivacy({params}:PageProps<"/[lang]/recovery-privacy">) {
  const {lang}=await params;
  if (lang!=="fr"&&lang!=="en") notFound();
  return <section className="mx-auto max-w-3xl px-4 pb-20 pt-32">
    <h1 className="text-3xl font-bold">{lang==="fr"?"Confidentialité et restitution":"Privacy and recovery"}</h1>
    <p className="my-4 text-muted">{lang==="fr"?
      "Les informations transmises servent à examiner votre demande et à vérifier votre droit à la restitution. Seul le personnel autorisé peut examiner un dossier. Le formulaire ne permet pas de consulter un registre de titulaires. Pour exercer vos droits ou signaler un problème, utilisez le canal de contact officiel.":
      "The information you provide is used to review the request and verify your right to recover an item. Only authorized staff can view a case. The form does not provide access to a directory of document holders. Use the official contact channel to exercise your rights or report a concern."}</p>
    <Link href={`/${lang}/contact`} className="text-accent underline">{lang==="fr"?"Contact":"Contact us"}</Link>
  </section>;
}
