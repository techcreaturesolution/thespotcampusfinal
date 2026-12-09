import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("DocumentManagementPage exists and wires /documents/me and /documents/categories", () => {
  const filePath = path.resolve("src/student/pages/preparation/DocumentManagementPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function DocumentManagementPage/);
  assert.match(content, /\/documents\/me/);
  assert.match(content, /\/documents\/categories/);
});
