import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("AlumniMentorshipPage exists and exports default component", () => {
  const filePath = path.resolve("src/student/pages/preparation/AlumniMentorshipPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function AlumniMentorshipPage/);
  assert.match(content, /\/mentorship\/mentors/);
  assert.match(content, /\/mentorship\/requests/);
});
