export const bundles = {
  technical: ["infrastructure", "users", "read", "edit", "review", "publish", "news", "moderate", "media", "recovery", "discover", "enquiries", "audit"],
  corporate: ["users", "read", "edit", "review", "publish", "news", "moderate", "media", "recovery", "discover", "enquiries", "audit"],
  publisher: ["read", "edit", "review", "publish", "news", "media"],
  editor: ["read", "edit", "media"],
  "agency-it": ["read", "edit", "publish", "media"],
  custodian: ["recovery"],
  moderator: ["moderate"],
  "service-agent": ["enquiries"],
  viewer: ["read", "audit"],
} as const;

export type Bundle = keyof typeof bundles;
export type Capability = (typeof bundles)[Bundle][number];
export type Scope = { agency_id: string | null; itinerary_id: string | null };
export type Assignment = Scope & { bundle: Bundle };
export type Actor = {
  id: string | null;
  email: string;
  name: string;
  fresh: boolean;
  sessionAt?: number;
  assignments: Assignment[];
};

export const globalScope: Scope = { agency_id: null, itinerary_id: null };

export function hasCapability(actor: Actor, capability: Capability, scope?: Scope): boolean {
  if (actor.id === null && capability !== "news" && capability !== "moderate") return false;
  return actor.assignments.some((grant) => {
    if (!(bundles[grant.bundle] as readonly Capability[] | undefined)?.includes(capability)) return false;
    if (!scope) return true;
    if (grant.agency_id && grant.agency_id !== scope.agency_id) return false;
    if (grant.itinerary_id && grant.itinerary_id !== scope.itinerary_id) return false;
    return true;
  });
}

export function canAssign(actor: Actor, grant: Assignment): boolean {
  if (!actor.fresh || !hasCapability(actor, "users", globalScope)) return false;
  return grant.bundle !== "technical" && (grant.bundle !== "corporate" || hasCapability(actor, "infrastructure", globalScope));
}
