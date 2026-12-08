import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const compMgrPath = path.resolve("src/components/readiness/ScoreComponentManager.jsx");
const readinessMgrPath = path.resolve("src/components/readiness/ReadinessScoreManager.jsx");

describe("S13-02 Configurable Score Components UI Wiring", () => {
  it("wires ScoreComponentManager endpoints for CRUD, validation, status toggle, and preview", () => {
    const src = fs.readFileSync(compMgrPath, "utf8");
    assert.ok(src.includes("/readiness/components"));
    assert.ok(src.includes("/readiness/components/validate"));
    assert.ok(src.includes("/readiness/components/preview"));
    assert.ok(src.includes("/status"));
    assert.ok(src.includes("Configurable Score Components"));
    assert.ok(src.includes("[Not Saved]"));
  });

  it("mounts ScoreComponentManager inside ReadinessScoreManager", () => {
    const mgr = fs.readFileSync(readinessMgrPath, "utf8");
    assert.ok(mgr.includes("ScoreComponentManager"));
    assert.ok(mgr.includes("Score Components"));
  });
});
