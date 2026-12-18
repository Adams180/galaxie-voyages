import Image from "next/image";
import Link from "next/link";
import type { Locale } from "@/lib/i18n";

const poster = "/campaigns/grille-tarifaire-fetes-2026.jpg";
const fares = [
  {
    from: "Yaoundé",
    trips: [
      { to: "Sangmélima", vip: 2500, classic: 2500 },
      { to: "Djoum", vip: 4000, classic: 4000 },
      { to: "Ebolowa", vip: 2500, classic: 2500 },
      { to: "Mbalmayo", vip: 1000, classic: 700 },
    ],
  },
  {
    from: "Sangmélima",
    trips: [
      { to: "Yaoundé", vip: 2500, classic: 2500 },
      { to: "Ebolowa", vip: null, classic: 1500 },
      { to: "Djoum", vip: 1500, classic: 1500 },
    ],
  },
] as const;

const copy = {
  fr: {
    greeting: "Joyeuses fêtes",
    title: "Grille tarifaire",
    lead: "Les tarifs au départ de Yaoundé et de Sangmélima, en un coup d’œil.",
    cta: "Voir les tarifs",
    poster: "Agrandir l’affiche tarifaire Galaxie Voyages",
    alt: "Affiche Galaxie Voyages « Joyeuses fêtes », en bleu et or.",
    from: "Au départ de",
    to: "Destination",
    classic: "Classique",
    notListed: "Non indiqué",
    note: "Achetez vos billets directement aux guichets de nos agences.",
  },
  en: {
    greeting: "Happy holidays",
    title: "Fare guide",
    lead: "See fares for departures from Yaoundé and Sangmélima.",
    cta: "View fares",
    poster: "Enlarge the Galaxie Voyages fare poster",
    alt: "Galaxie Voyages holiday fare poster in blue and gold.",
    from: "Departing from",
    to: "Destination",
    classic: "Standard",
    notListed: "Not listed",
    note: "Buy your tickets directly at our agency ticket counters.",
  },
} satisfies Record<Locale, Record<string, string>>;

const formatFare = (fare: number) => fare.toString().replace(/\B(?=(\d{3})+(?!\d))/g, "\u202f") + "\u00a0FCFA";

export default function HolidayFares({ lang, full = false }: { lang: Locale; full?: boolean }) {
  const t = copy[lang];
  return (
    <section id="tarifs" aria-labelledby="fares-heading" className="mx-auto max-w-6xl scroll-mt-24 px-4 py-10 sm:px-6 sm:py-14">
      <div className="gv-holiday-card grid items-center gap-6 rounded-3xl border border-gold-400/30 p-5 sm:p-8 md:grid-cols-2 md:gap-10">
        <div>
          <p className="inline-flex items-center gap-2 rounded-full border border-gold-400/30 bg-gold-400/10 px-3 py-1 text-xs font-semibold uppercase tracking-widest text-gold-300">
            <span aria-hidden="true">✦</span>{t.greeting}
          </p>
          <h2 id="fares-heading" className="mt-3 text-3xl font-black tracking-tight sm:text-4xl">{t.title}</h2>
          <p className="mt-2 max-w-sm text-sm leading-relaxed text-blue-100 sm:text-base">{t.lead}</p>
          {!full && (
            <Link href={`/${lang}/destinations#tarifs`} className="mt-5 inline-flex min-h-11 items-center gap-2 rounded-full bg-gold-300 px-5 py-2 text-sm font-bold text-navy-950 hover:bg-gold-400">
              {t.cta}<span aria-hidden="true">→</span>
            </Link>
          )}
        </div>
        <a href={poster} aria-label={t.poster} className="block overflow-hidden rounded-xl border border-white/20 bg-white focus-visible:outline-gold-300">
          <Image src={poster} width={1080} height={689} unoptimized alt={t.alt} className="h-auto w-full" />
        </a>
      </div>
      {full && (
        <>
          <div className="mt-6 grid gap-4 md:grid-cols-2">
            {fares.map(({ from, trips }) => (
              <div key={from} className="rounded-2xl border border-line bg-surface px-3 pb-2 shadow-sm sm:px-5">
                <table className="w-full table-fixed text-sm text-fg">
                  <caption className="py-4 text-left text-base font-extrabold text-fg">{t.from} {from}</caption>
                  <thead className="border-b border-line text-xs text-muted">
                    <tr>
                      <th scope="col" className="w-[39%] py-2 text-left">{t.to}</th>
                      <th scope="col" className="py-2 text-right">VIP</th>
                      <th scope="col" className="py-2 text-right">{t.classic}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {trips.map(({ to, vip, classic }) => (
                      <tr key={to}>
                        <th scope="row" className="py-3 pr-1 text-left font-semibold">{to}</th>
                        <td className="py-3 text-right tabular-nums">{vip == null ? <abbr title={t.notListed}>—</abbr> : formatFare(vip)}</td>
                        <td className="py-3 text-right tabular-nums">{formatFare(classic)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ))}
          </div>
          <p className="mt-4 text-sm text-muted">{t.note}</p>
        </>
      )}
    </section>
  );
}
