import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(import.meta.dirname, "..");

test("S3-09 CreateJobModal and OpeningList handle application_deadline and APPLICATION_DEADLINE_PASSED", () => {
  const createSrc = fs.readFileSync(
    path.join(ROOT, "src/company/components/CreateJobModal.jsx"),
    "utf8",
  );
  const openingSrc = fs.readFileSync(
    path.join(ROOT, "src/student/pages/OpeningList.jsx"),
    "utf8",
  );

  assert.match(createSrc, /name="application_deadline"/);
  assert.match(openingSrc, /APPLICATION_DEADLINE_PASSED/);
  assert.match(openingSrc, /job\.application_deadline/);
});
