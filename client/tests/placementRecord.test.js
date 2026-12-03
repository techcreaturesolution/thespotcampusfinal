import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  formatPlacementPackage,
  getPlacementStatusBadgeClass,
  PLACEMENT_STATUS_OPTIONS,
} from "../src/utils/placementRecord.js";

describe("S8-09 Client Placement Record Helpers & Route Wiring", () => {
  test("formatPlacementPackage and getPlacementStatusBadgeClass format cleanly", () => {
    assert.ok(PLACEMENT_STATUS_OPTIONS.includes("CONFIRMED"));
    assert.match(formatPlacementPackage({ total_ctc: 1800000, currency: "INR" }), /INR 18,00,000/);
    assert.match(getPlacementStatusBadgeClass("CONFIRMED"), /emerald/);
    assert.match(getPlacementStatusBadgeClass("REVOKED"), /rose/);
  });

  test("App.jsx wires PlacementsDashboardPage and StudentPlacementPage routes", () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/App.jsx"),
      "utf8",
    );
    assert.match(appSource, /PlacementsDashboardPage/);
    assert.match(appSource, /StudentPlacementPage/);
    assert.match(appSource, /"placements"/);
    assert.match(appSource, /"student\/placement"/);
  });
});
