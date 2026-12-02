import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  buildApplicationPayload,
  formatResumeUpdatedLabel,
  validateResumeSelection,
} from "../src/student/utils/resumeSelection.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-02 — Client Resume Selection Helper & UI Wiring", () => {
  const resumes = [
    { id: "r1", source_type: "RESUME_VERSION", name: "Backend Resume", isDefault: true },
    { id: "r2", source_type: "DOCUMENT", name: "General PDF", fileName: "general.pdf", isDefault: false },
  ];

  it("requires an explicit resume selection before applying", () => {
    const missing = validateResumeSelection("", resumes);
    assert.equal(missing.valid, false);
    assert.equal(missing.error, "Resume is required to apply.");

    const unknown = validateResumeSelection("other-id", resumes);
    assert.equal(unknown.valid, false);
  });

  it("validates selected resume and builds application payload with updated selection", () => {
    const check = validateResumeSelection("r2", resumes);
    assert.equal(check.valid, true);

    const payload = buildApplicationPayload({
      selectedResume: check.selected,
      placementDriveId: "drive-123",
    });
    assert.equal(payload.resumeId, "r2");
    assert.equal(payload.source_type, "DOCUMENT");
    assert.equal(payload.document_id, "r2");
    assert.equal(payload.placement_drive_id, "drive-123");
  });

  it("formats updated timestamp labels cleanly", () => {
    assert.equal(formatResumeUpdatedLabel(new Date().toISOString()), "Updated today");
    assert.equal(formatResumeUpdatedLabel(null), "Recently updated");
  });

  it("wires ApplyResumeModal into OpeningList, PlacementDrives, and submitted resume into ApplyList", () => {
    const modalSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/components/ApplyResumeModal.jsx"),
      "utf8",
    );
    const openingSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/pages/OpeningList.jsx"),
      "utf8",
    );
    const drivesSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/common/pages/PlacementDrives.jsx"),
      "utf8",
    );
    const applyListSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/pages/ApplyList.jsx"),
      "utf8",
    );

    assert.match(modalSrc, /\/student\/me\/resumes/);
    assert.match(modalSrc, /\/application\/\$\{job\._id\}/);
    assert.match(openingSrc, /ApplyResumeModal/);
    assert.match(drivesSrc, /ApplyResumeModal/);
    assert.match(applyListSrc, /Resume Submitted:/);
  });
});
