import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-03 — Client Duplicate Application & Double-Submit Protection", () => {
  it("shows Applied / Already Applied state and double-submit protection across OpeningList, PlacementDrives, and ApplyResumeModal", () => {
    const openingSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/pages/OpeningList.jsx"),
      "utf8",
    );
    const drivesSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/common/pages/PlacementDrives.jsx"),
      "utf8",
    );
    const modalSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/components/ApplyResumeModal.jsx"),
      "utf8",
    );

    assert.match(openingSrc, /job\.isApplied/);
    assert.match(openingSrc, /Applied/);
    assert.match(drivesSrc, /drive\.has_applied/);
    assert.match(drivesSrc, /Already Applied/);
    assert.match(modalSrc, /disabled=\{submitting/);
    assert.match(modalSrc, /Submitting\.\.\./);
    assert.match(modalSrc, /ALREADY_APPLIED/);
    assert.match(modalSrc, /DUPLICATE_APPLICATION/);
  });
});
