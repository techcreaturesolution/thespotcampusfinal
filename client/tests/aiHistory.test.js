import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/StudentAiHistory.jsx");
const appPath = path.resolve("src/App.jsx");

describe("S14-12 AI Response and Usage History UI Wiring", () => {
  it("wires StudentAiHistory endpoints, filters, pagination, and CSV export", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/ai-history/me"));
    assert.ok(src.includes("/ai-history/export"));
    assert.ok(src.includes("AI Response & Usage History"));
    assert.ok(src.includes("All AI Features"));
    assert.ok(src.includes("Export CSV"));
  });

  it("mounts StudentAiHistory in App.jsx", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    assert.ok(appSrc.includes("StudentAiHistory"));
    assert.ok(appSrc.includes("student/ai-history"));
  });
});
