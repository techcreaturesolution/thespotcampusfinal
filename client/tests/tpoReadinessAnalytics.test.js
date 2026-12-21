import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const widgetPath = path.resolve("src/tpo/components/TpoReadinessAnalyticsWidget.jsx");
const tpoDashPath = path.resolve("src/tpo/pages/TpoAnalyticsPage.jsx");

describe("S13-13 TPO Readiness Analytics UI Wiring", () => {
  it("wires TpoReadinessAnalyticsWidget endpoints for analytics, drill-down, and CSV export", () => {
    const src = fs.readFileSync(widgetPath, "utf8");
    assert.ok(src.includes("/readiness/tpo/analytics"));
    assert.ok(src.includes("/readiness/tpo/students/"));
    assert.ok(src.includes("/readiness/tpo/export"));
    assert.ok(src.includes("TPO Institutional Readiness Analytics"));
    assert.ok(src.includes("by_branch"));
    assert.ok(src.includes("by_department"));
    assert.ok(src.includes("component_analytics"));
    assert.ok(src.includes("historical_trends"));
    assert.ok(src.includes("target_profile_code"));
    assert.ok(src.includes("placement_target_analytics"));
  });

  it("mounts TpoReadinessAnalyticsWidget inside TpoDashboard", () => {
    const dash = fs.readFileSync(tpoDashPath, "utf8");
    assert.ok(dash.includes("TpoReadinessAnalyticsWidget"));
  });
});
