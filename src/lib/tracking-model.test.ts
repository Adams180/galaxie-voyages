import assert from "node:assert/strict";
import test from "node:test";
import { publicTrackingResult, trackingKind } from "./tracking-model.ts";

test("public references only admit the two opaque tracking domains", () => {
  assert.equal(trackingKind("gc1_" + "A".repeat(32)), "parcel");
  assert.equal(trackingKind("gb1_" + "A".repeat(32)), "baggage");
  assert.equal(trackingKind("TMSX-P2:1." + "A".repeat(130)), null);
  assert.equal(trackingKind("YDE-EBL-181226-0301"), null);
  assert.equal(trackingKind("gc1_" + "A".repeat(31)), null);
});

test("baggage shows the physical event time and strips internal fields", () => {
  const time = "2026-12-17T22:59:00+00:00";
  assert.deepEqual(publicTrackingResult("baggage", {
    status: "partially_returned", expectedPieces: 3, receivedPieces: 2, returnedPieces: 1,
    passenger: "private", privatePhoto: "private",
    milestones: [{
      code: "partially_returned", effectiveAt: time, ingestedAt: "2026-12-18T15:00:00+00:00", operatorId: "private",
    }],
  }), {
    kind: "baggage", status: "partially_returned", counts: { expected: 3, received: 2, returned: 1 },
    milestones: [{ code: "partially_returned", at: time }],
  });
});

test("public display refuses invalid aggregate custody and private events", () => {
  assert.equal(publicTrackingResult("baggage", {
    status: "returned", expectedPieces: 3, receivedPieces: 1, returnedPieces: 2,
    milestones: [{ code: "returned", effectiveAt: "2026-12-18T15:00:00+00:00" }],
  }), null);
  assert.equal(publicTrackingResult("parcel", {
    status: "registered", milestones: [{ code: "incident_reported", at: "2026-12-18T15:00:00+00:00" }],
  }), null);
});
