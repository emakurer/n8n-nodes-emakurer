import test from "node:test";
import assert from "node:assert/strict";
import { evaluateCoverage, isSjaelland, normalizePostcode } from "../src/helpers/coverage";
import { validateDryParcel, validateWeightKg } from "../src/helpers/goods";

test("Sjælland postal rules accept road-connected Sjælland/Møn/Bogø and reject islands/Bornholm/Fyn/Jylland", () => {
  assert.equal(normalizePostcode("DK-2630"), 2630);
  assert.equal(normalizePostcode(" 4780 "), 4780);
  assert.equal(normalizePostcode("invalid"), null);

  for (const zip of [1000, 2100, 2630, 3699, 4000, 4140, 4780, 4793]) {
    assert.equal(isSjaelland(zip), true, "Expected Sjælland zip " + zip);
  }
  for (const zip of [3700, 3799, 4244, 4245, 4305, 4592, 4800, 4900, 5000, 6000, 8000, 9000]) {
    assert.equal(isSjaelland(zip), false, "Expected non-Sjælland zip " + zip);
  }
});

test("Cut-off and delivery day calculation uses Europe/Copenhagen", () => {
  // Monday 2026-12-21 at 14:30 CET (13:30 UTC) -> before 16:00 cut-off -> same day evening
  const monBefore = evaluateCoverage({
    postalCode: "2630",
    country: "DK",
    cutoff: "16:00",
    now: new Date("2026-12-21T13:30:00Z"),
  });
  assert.equal(monBefore.eligible, true);
  assert.equal(monBefore.isBeforeCutoff, true);
  assert.equal(monBefore.sameDayEligible, true);
  assert.equal(monBefore.promisedDeliveryDate, "2026-12-21");
  assert.equal(monBefore.deliveryWindow, "18:15-22:30");
  assert.match(monBefore.deliverySentenceDa ?? "", /i aften/i);

  // Monday 2026-12-21 at 16:15 CET (15:15 UTC) -> after 16:00 cut-off -> Tuesday
  const monAfter = evaluateCoverage({
    postalCode: "2630",
    country: "DK",
    cutoff: "16:00",
    now: new Date("2026-12-21T15:15:00Z"),
  });
  assert.equal(monAfter.eligible, true);
  assert.equal(monAfter.sameDayEligible, false);
  assert.equal(monAfter.promisedDeliveryDate, "2026-12-22");
  assert.match(monAfter.deliverySentenceDa ?? "", /tirsdag aften/i);

  // Sunday 2026-12-20 at 12:00 CET -> next weekday is Monday 2026-12-21
  const sunday = evaluateCoverage({
    postalCode: "2630",
    country: "DK",
    cutoff: "16:00",
    now: new Date("2026-12-20T11:00:00Z"),
  });
  assert.equal(sunday.eligible, true);
  assert.equal(sunday.sameDayEligible, false);
  assert.equal(sunday.promisedDeliveryDate, "2026-12-21");
  assert.match(sunday.deliverySentenceDa ?? "", /mandag aften/i);
});

test("Dry parcel and weight <= 11 kg validation", () => {
  assert.equal(validateDryParcel("Sneakers og t-shirt").allowed, true);
  assert.equal(validateDryParcel("Frossen kylling til frost").allowed, false);
  assert.equal(validateDryParcel("Chilled dairy box").allowed, false);
  assert.equal(validateDryParcel("Kølevare 4 grader").allowed, false);

  assert.equal(validateWeightKg(11).allowed, true);
  assert.equal(validateWeightKg(2.4567).normalizedWeightKg, 2.457);
  assert.equal(validateWeightKg(11.1).allowed, false);
  assert.equal(validateWeightKg(-1).allowed, false);

  const nonDk = evaluateCoverage({ postalCode: "2630", country: "SE" });
  assert.equal(nonDk.eligible, false);
  assert.equal(nonDk.postalEligible, false);

  const heavy = evaluateCoverage({ postalCode: "2630", weightKg: 14 });
  assert.equal(heavy.eligible, false);
  assert.equal(heavy.postalEligible, true);
  assert.equal(heavy.weightAllowed, false);

  const frozen = evaluateCoverage({ postalCode: "2630", goodsDescription: "Frozen fish" });
  assert.equal(frozen.eligible, false);
  assert.equal(frozen.dryParcelAllowed, false);
});
