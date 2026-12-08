import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const assistantPath = path.resolve("src/student/pages/preparation/StudentCareerAssistant.jsx");
const appPath = path.resolve("src/App.jsx");
const readinessDashPath = path.resolve("src/student/pages/preparation/StudentReadinessDashboard.jsx");
const tpoWidgetPath = path.resolve("src/tpo/components/TpoReadinessAnalyticsWidget.jsx");

describe("S14-01 AI Career Assistant UI Wiring", () => {
  it("wires StudentCareerAssistant endpoints, chat history, suggested questions, plans, and retry states", () => {
    const src = fs.readFileSync(assistantPath, "utf8");
    assert.ok(src.includes("/career-assistant/overview"));
    assert.ok(src.includes("/career-assistant/conversations"));
    assert.ok(src.includes("/career-assistant/chat"));
    assert.ok(src.includes("/career-assistant/plans"));
    assert.ok(src.includes("/career-assistant/preferences"));
    assert.ok(src.includes("Approve Plan"));
    assert.ok(src.includes("Retry"));
    assert.ok(src.includes("AI Career Assistant"));
  });

  it("mounts StudentCareerAssistant in App.jsx and links it from StudentReadinessDashboard and TpoReadinessAnalyticsWidget", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    const dashSrc = fs.readFileSync(readinessDashPath, "utf8");
    const tpoSrc = fs.readFileSync(tpoWidgetPath, "utf8");
    assert.ok(appSrc.includes("StudentCareerAssistant"));
    assert.ok(appSrc.includes("student/career-assistant"));
    assert.ok(dashSrc.includes("/student/career-assistant"));
    assert.ok(tpoSrc.includes("/career-assistant/tpo/analytics"));
  });
});
