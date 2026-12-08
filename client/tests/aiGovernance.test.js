import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const studentPagePath = path.resolve("src/student/pages/preparation/StudentAiUsage.jsx");
const adminWidgetPath = path.resolve("src/tpo/components/AiGovernanceWidget.jsx");
const appPath = path.resolve("src/App.jsx");

describe("S14-10 AI Usage and Access Controls UI Wiring", () => {
  it("wires StudentAiUsage and AiGovernanceWidget endpoints", () => {
    const stuSrc = fs.readFileSync(studentPagePath, "utf8");
    const admSrc = fs.readFileSync(adminWidgetPath, "utf8");
    assert.ok(stuSrc.includes("/ai-governance/usage/me"));
    assert.ok(stuSrc.includes("My AI Usage & Quotas"));
    assert.ok(admSrc.includes("/ai-governance/analytics"));
    assert.ok(admSrc.includes("/ai-governance/policies"));
  });

  it("mounts StudentAiUsage in App.jsx", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    assert.ok(appSrc.includes("StudentAiUsage"));
    assert.ok(appSrc.includes("student/ai-usage"));
  });
});
