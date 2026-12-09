import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const stuPath = path.resolve("src/student/pages/preparation/StudentCareerEvents.jsx");
const mgrPath = path.resolve("src/tpo/components/CareerEventManager.jsx");
const appPath = path.resolve("src/App.jsx");

describe("S15-01 Career Event Management UI Wiring", () => {
  it("wires StudentCareerEvents and CareerEventManager endpoints", () => {
    const stuSrc = fs.readFileSync(stuPath, "utf8");
    const mgrSrc = fs.readFileSync(mgrPath, "utf8");
    assert.ok(stuSrc.includes("/career-events"));
    assert.ok(stuSrc.includes("Career Events & Workshops"));
    assert.ok(mgrSrc.includes("/career-events"));
    assert.ok(mgrSrc.includes("Career Event Management"));
  });

  it("mounts StudentCareerEvents in App.jsx", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    assert.ok(appSrc.includes("StudentCareerEvents"));
    assert.ok(appSrc.includes("student/career-events"));
  });
});
