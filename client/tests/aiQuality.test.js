import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const widgetPath = path.resolve("src/tpo/components/AiQualityMonitoringWidget.jsx");

describe("S14-13 AI Evaluation and Quality Monitoring UI Wiring", () => {
  it("wires AiQualityMonitoringWidget endpoints and benchmark runner", () => {
    const src = fs.readFileSync(widgetPath, "utf8");
    assert.ok(src.includes("/ai-quality/analytics"));
    assert.ok(src.includes("/ai-quality/benchmarks/run"));
    assert.ok(src.includes("AI Evaluation & Quality Monitoring"));
    assert.ok(src.includes("Run Benchmarks"));
  });
});
