import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("RecruiterPortalPage exists and wires /recruiter/dashboard and /recruiter/team", () => {
  const filePath = path.resolve("src/recruiter/pages/RecruiterPortalPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function RecruiterPortalPage/);
  assert.match(content, /\/recruiter\/dashboard/);
  assert.match(content, /\/recruiter\/team/);
});
