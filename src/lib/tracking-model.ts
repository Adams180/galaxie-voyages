const parcelStatuses = ["registered", "in_transit", "partially_received", "received", "ready_for_collection", "partially_collected", "collected"];
const baggageStatuses = ["registered", "loaded", "partially_received", "received", "partially_returned", "returned"];

export type TrackingKind = "parcel" | "baggage";
export type TrackingResult = {
  kind: TrackingKind;
  status: string;
  milestones: { code: string; at: string }[];
  counts?: { expected: number; received: number; returned: number };
};

export function trackingKind(reference: unknown): TrackingKind | null {
  if (typeof reference !== "string" || !/^g[cb]1_[A-Za-z0-9_-]{32}$/.test(reference)) return null;
  return reference.startsWith("gc1_") ? "parcel" : "baggage";
}

function object(data: unknown): Record<string, unknown> | null {
  return data && typeof data === "object" && !Array.isArray(data) ? data as Record<string, unknown> : null;
}

export function publicTrackingResult(kind: TrackingKind, data: unknown): TrackingResult | null {
  const input = object(data);
  const codes = kind === "parcel" ? parcelStatuses : baggageStatuses;
  if (!input || typeof input.status !== "string" || !codes.includes(input.status)
    || !Array.isArray(input.milestones) || input.milestones.length < 1 || input.milestones.length > 16) return null;
  const milestones: TrackingResult["milestones"] = [];
  for (const candidate of input.milestones) {
    const entry = object(candidate);
    const timestamp = kind === "parcel" ? entry?.at : entry?.effectiveAt;
    if (!entry || typeof entry.code !== "string" || !codes.includes(entry.code)
      || typeof timestamp !== "string" || !Number.isFinite(Date.parse(timestamp))) return null;
    milestones.push({ code: entry.code, at: timestamp });
  }
  const result: TrackingResult = { kind, status: input.status, milestones };
  if (kind === "baggage") {
    const [expected, received, returned] = [input.expectedPieces, input.receivedPieces, input.returnedPieces];
    if (typeof expected !== "number" || typeof received !== "number" || typeof returned !== "number"
      || ![expected, received, returned].every(Number.isInteger) || expected < 1 || expected > 100
      || returned < 0 || received < returned || expected < received) return null;
    result.counts = { expected, received, returned };
  }
  return result;
}
