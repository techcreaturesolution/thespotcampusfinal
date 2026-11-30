import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-08 JobResumeConfigModal and OpeningList are wired cleanly without college_id", () => {
  const modalSrc = fs.readFileSync(
    path.join(ROOT, "src/student/components/JobResumeConfigModal.jsx"),
    "utf8",
  );
  const openingSrc = fs.readFileSync(
    path.join(ROOT, "src/student/pages/OpeningList.jsx"),
    "utf8",
  );

  assert.match(modalSrc, /\/resume-versions\/job-config\/\$\{job\._id\}/);
  assert.match(modalSrc, /Default Resume:/);
  assert.match(modalSrc, /Configured Resume for This Job/);
  assert.match(modalSrc, /Submitted Application Resume:/);
  assert.match(openingSrc, /JobResumeConfigModal/);
  assert.equal(/\bcollege_?id\b/i.test(modalSrc), false);
});
