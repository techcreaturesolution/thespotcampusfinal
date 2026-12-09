import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("CalendarIntegrationsPage exists and wires /calendar-integrations endpoints", () => {
  const filePath = path.resolve("src/student/pages/preparation/CalendarIntegrationsPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function CalendarIntegrationsPage/);
  assert.match(content, /\/calendar-integrations\/providers/);
  assert.match(content, /\/calendar-integrations\/accounts/);
});
