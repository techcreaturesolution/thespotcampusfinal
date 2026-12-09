import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const pagePath = path.resolve("src/student/pages/preparation/AlumniDirectoryPage.jsx");
const appPath = path.resolve("src/App.jsx");

describe("S15-02 Alumni Management UI Wiring", () => {
  it("wires AlumniDirectoryPage endpoints and mentorship request", () => {
    const src = fs.readFileSync(pagePath, "utf8");
    assert.ok(src.includes("/alumni/directory"));
    assert.ok(src.includes("/alumni/mentorship/requests"));
    assert.ok(src.includes("Alumni Directory & Mentorship"));
    assert.ok(src.includes("Request Mentorship"));
  });

  it("mounts AlumniDirectoryPage in App.jsx", () => {
    const appSrc = fs.readFileSync(appPath, "utf8");
    assert.ok(appSrc.includes("AlumniDirectoryPage"));
    assert.ok(appSrc.includes("student/alumni"));
  });
});
