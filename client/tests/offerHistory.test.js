import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  formatOfferHistoryDate,
  getOfferHistoryCategoryClass,
  OFFER_HISTORY_CATEGORIES,
} from "../src/utils/offerHistory.js";

describe("S8-11 Client Offer History Helpers & Route Wiring", () => {
  test("OFFER_HISTORY_CATEGORIES and formatting helpers work cleanly", () => {
    assert.equal(OFFER_HISTORY_CATEGORIES.length, 9);
    assert.match(getOfferHistoryCategoryClass("PACKAGE"), /indigo/);
    assert.match(getOfferHistoryCategoryClass("RESPONSE"), /emerald/);
    assert.match(getOfferHistoryCategoryClass("JOINING"), /amber/);
    assert.equal(formatOfferHistoryDate(null), "—");
  });

  test("App.jsx wires OfferHistoryPage routes for both Student and Manager roles", () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/App.jsx"),
      "utf8",
    );
    assert.match(appSource, /OfferHistoryPage/);
    assert.match(appSource, /offers\/:offerId\/history/);
    assert.match(appSource, /student\/offers\/:offerId\/history/);
  });
});
