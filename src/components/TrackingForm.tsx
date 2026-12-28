"use client";

import { useEffect, useState, type FormEvent } from "react";
import { trackingKind, type TrackingResult } from "@/lib/tracking-model";

const labels: Record<string, [string, string]> = {
  registered: ["Enregistré", "Registered"],
  loaded: ["Bagages embarqués", "Baggage loaded"],
  in_transit: ["En transit", "In transit"],
  partially_received: ["Réception partielle", "Partially received"],
  received: ["Arrivé à destination", "Arrived at destination"],
  ready_for_collection: ["Disponible pour retrait", "Ready for collection"],
  partially_collected: ["Retrait partiel", "Partially collected"],
  collected: ["Remis", "Collected"],
  partially_returned: ["Restitution partielle", "Partially returned"],
  returned: ["Bagages restitués", "Baggage returned"],
};

export default function TrackingForm({ french }: { french: boolean }) {
  const [reference, setReference] = useState("");
  const [result, setResult] = useState<TrackingResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [issue, setIssue] = useState<"miss" | "limit" | "service" | null>(null);

  useEffect(() => {
    const value = window.location.hash.slice(1);
    if (!trackingKind(value)) return;
    const fillReference = window.setTimeout(() => {
      setReference(value);
      window.history.replaceState(window.history.state, "", window.location.pathname);
    }, 0);
    return () => window.clearTimeout(fillReference);
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = reference.trim();
    setResult(null);
    setIssue(null);
    if (!trackingKind(value)) { setIssue("miss"); return; }
    setBusy(true);
    try {
      const response = await fetch("/api/tracking", {
        method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ reference: value }),
      });
      if (response.ok) setResult(await response.json());
      else setIssue(response.status === 404 ? "miss" : response.status === 429 ? "limit" : "service");
    } catch {
      setIssue("service");
    } finally {
      setBusy(false);
    }
  }

  const date = new Intl.DateTimeFormat(french ? "fr-CM" : "en-CM", {
    dateStyle: "medium", timeStyle: "short", timeZone: "Africa/Douala",
  });
  const label = (code: string) => labels[code]?.[french ? 0 : 1] ?? "";
  const message = issue === "miss" ? (french ? "Référence introuvable. Vérifiez le code figurant sur votre document." : "Reference not found. Check the code on your document.")
    : issue === "limit" ? (french ? "Patientez une minute avant de réessayer." : "Wait a minute before trying again.")
      : (french ? "Le suivi est momentanément indisponible." : "Tracking is temporarily unavailable.");

  return (
    <>
      <form onSubmit={submit} className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-7">
        <label htmlFor="tracking-reference" className="block font-semibold">{french ? "Référence de suivi" : "Tracking reference"}</label>
        <input id="tracking-reference" value={reference} onChange={(event) => setReference(event.target.value)}
          autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={36} required
          className="mt-2 w-full rounded-xl border border-line bg-page px-3 py-3 text-fg focus-visible:outline-2 focus-visible:outline-accent"
          placeholder={french ? "Code figurant sur le document" : "Code printed on your document"} />
        <button type="submit" disabled={busy} className="mt-4 rounded-xl bg-teal-700 px-5 py-3 font-semibold text-white hover:bg-teal-800 disabled:opacity-60">
          {busy ? (french ? "Recherche…" : "Searching…") : (french ? "Consulter le suivi" : "Track")}
        </button>
        {issue && <p role="alert" className="mt-4 text-sm text-muted">{message}</p>}
      </form>
      {result && (
        <section aria-live="polite" className="mt-6 rounded-2xl border border-line bg-surface p-5 sm:p-7">
          <h2 className="text-xl font-semibold">{label(result.status)}</h2>
          {result.counts && <p className="mt-2 text-sm text-muted">{french
            ? `${result.counts.received}/${result.counts.expected} réceptionnés · ${result.counts.returned} restitués`
            : `${result.counts.received}/${result.counts.expected} received · ${result.counts.returned} returned`}</p>}
          <ol className="mt-4 divide-y divide-line border-y border-line">
            {result.milestones.map((milestone, index) => <li key={`${milestone.code}:${index}`} className="flex flex-wrap justify-between gap-2 py-3 text-sm">
              <span className="font-medium">{label(milestone.code)}</span>
              <time dateTime={milestone.at} className="text-muted">{date.format(new Date(milestone.at))}</time>
            </li>)}
          </ol>
        </section>
      )}
    </>
  );
}
