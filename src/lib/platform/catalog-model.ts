export const modules = {
  itineraries: ["Itinéraires","Itineraries"], agencies: ["Agences","Agencies"], gallery: ["Galerie et médiathèque","Gallery and media"],
  services: ["Services","Services"], pages: ["Pages du site","Site pages"], notices: ["Annonces","Announcements"],
  fleet: ["Flotte","Fleet"], careers: ["Carrières","Careers"], legal: ["Mentions légales","Legal"], navigation: ["Navigation et référencement","Navigation and search"],
} as const;

export type Kind = keyof typeof modules;
export type Payload = Record<string, string | string[] | number | boolean>;
export type Input = readonly [key: string, fr: string, en: string, type: "text" | "lines" | "long" | "number" | "check" | "date" | "link" | "agency" | "media", required?: boolean];
export const base: Input[] = [
  ["frTitle","Titre français","French title","text",true], ["enTitle","Titre anglais","English title","text",true],
  ["frBody","Description française","French description","long"], ["enBody","Description anglaise","English description","long"],
  ["frMeta","Méta-description française","French meta description","text"], ["enMeta","Méta-description anglaise","English meta description","text"],
  ["starts","Visible à partir du (UTC)","Visible from (UTC)","date"], ["ends","Visible jusqu’au (UTC)","Visible until (UTC)","date"],
  ["order","Ordre d’affichage","Display order","number"],
];
export const inputs: Record<Kind, Input[]> = {
  itineraries: [
    ["origin","Ville de départ","Origin city","text",true], ["destination","Ville d’arrivée","Destination city","text",true],
    ["bidirectional","Aller-retour confirmé","Confirmed return service","check"],
    ["originAgency","Agence de départ","Departure agency","agency"], ["destinationAgency","Agence d’arrivée","Arrival agency","agency"],
    ["stops","Arrêts intermédiaires (un par ligne)","Intermediate stops (one per line)","lines"],
    ["hours","Durée estimée en heures","Estimated hours","number"], ["km","Distance vérifiée en km","Verified kilometres","number"],
    ["days","Jours d’exploitation (un par ligne)","Operating days (one per line)","lines"],
    ["departures","Départs (HH:mm, un par ligne)","Departures (HH:mm, one per line)","lines"],
    ["classes","Classes de service (une par ligne)","Service classes (one per line)","lines"],
    ["fare","Tarif indicatif approuvé","Approved informational fare","text"],
    ["passengerServices","Services voyageurs","Passenger services","lines"], ["popular","Mettre en avant","Feature this route","check"],
    ["frInstructions","Consignes en français","French travel instructions","long"], ["enInstructions","Consignes en anglais","English travel instructions","long"],
    ["frException","Exception temporaire en français","French temporary schedule exception","long"], ["enException","Exception temporaire en anglais","English temporary schedule exception","long"],
    ["exceptionEnd","Fin de l’exception (UTC)","Exception ends (UTC)","date"], ["suspended","Service temporairement suspendu","Temporarily suspended","check"], ["image","Photo de l’itinéraire","Itinerary photo","media"],
  ],
  agencies: [
    ["city","Ville","Town","text",true], ["address","Adresse physique","Physical address","text",true],
    ["lat","Latitude vérifiée","Verified latitude","number"], ["lng","Longitude vérifiée","Verified longitude","number"],
    ["hours","Horaires habituels","Opening hours","lines"], ["specialHours","Horaires exceptionnels","Special hours","lines"],
    ["phones","Téléphones voyageurs (+237…, un par ligne)","Passenger phones (+237…, one per line)","lines"],
    ["phoneCities","Destinations de ces numéros (même ordre)","Destinations for these numbers (same order)","lines"],
    ["corporatePhone","Téléphone principal du site","Primary website telephone","text"],
    ["poBox","Boîte postale","Postal box","text"],
    ["courier","Téléphones messagerie","Courier phones","lines"], ["whatsapp","WhatsApp","WhatsApp","text"], ["email","Courriel","Email","text"],
    ["available","Services disponibles","Available services","lines"], ["image","Photo d’agence","Agency photo","media"],
    ["frAccess","Accessibilité en français","French accessibility guidance","long"], ["enAccess","Accessibilité en anglais","English accessibility guidance","long"],
  ],
  gallery: [["cover","Photo de couverture","Album cover","media"], ["images","Photos ordonnées","Ordered photos","lines"], ["frAlt","Texte alternatif français","French alternative text","text"], ["enAlt","Texte alternatif anglais","English alternative text","text"], ["tags","Mots-clés","Tags","lines"]],
  services: [["image","Photo","Photo","media"], ["referenceAgency","Agence de contact","Contact agency","agency"], ["frFaq","Questions fréquentes en français","French frequently asked questions","long"], ["enFaq","Questions fréquentes en anglais","English frequently asked questions","long"]],
  pages: [["image","Image","Image","media"], ["link","Lien d’action","Call-to-action link","link"], ["frCta","Libellé du bouton français","French button label","text"], ["enCta","Libellé du bouton anglais","English button label","text"]],
  notices: [["severity","Priorité (info, warning, urgent)","Severity (info, warning, urgent)","text",true]],
  fleet: [["image","Photo du véhicule","Vehicle image","media"], ["amenities","Équipements","Amenities","lines"], ["seats","Places (si vérifié)","Seats (when verified)","number"]],
  careers: [["location","Lieu du poste","Job location","text"], ["apply","Canal de candidature approuvé","Approved application channel","link"]],
  legal: [],
  navigation: [["link","Lien approuvé","Approved link","link",true], ["formerPath","Ancien chemin interne","Previous internal path","text"], ["footer","Afficher dans le pied de page","Show in footer","check"]],
};
export function kind(value: unknown): Kind | undefined {
  return typeof value === "string" && Object.hasOwn(modules, value) ? value as Kind : undefined;
}
export function slugify(value: string) {
  return value.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g,"").replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"").slice(0,100).replace(/-$/,"");
}
export function approvedLink(value: string) {
  if (value.startsWith("/") && /^\/[a-z0-9/_-]*(?:\?[a-z0-9%&=_-]*)?$/i.test(value) && !value.startsWith("//")) return true;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && !url.username && !url.password &&
      ["www.galaxievoyages.cm","galaxievoyages.cm","wa.me"].includes(url.hostname);
  } catch { return false; }
}
