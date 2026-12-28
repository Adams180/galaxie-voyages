import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { isLocale } from "@/lib/i18n";
import TrackingForm from "@/components/TrackingForm";

export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false }, referrer: "no-referrer" };

export default async function TrackingPage({ params }: PageProps<"/[lang]/suivi">) {
  const { lang } = await params;
  if (!isLocale(lang) || process.env.COURIER_TRACKING_ENABLED !== "1") notFound();
  const french = lang === "fr";
  return (
    <section className="mx-auto max-w-2xl px-4 py-12 sm:px-6 sm:py-18">
      <h1 className="text-3xl font-bold tracking-tight text-fg sm:text-4xl">
        {french ? "Suivi colis et bagages" : "Parcel and baggage tracking"}
      </h1>
      <TrackingForm french={french} />
    </section>
  );
}
