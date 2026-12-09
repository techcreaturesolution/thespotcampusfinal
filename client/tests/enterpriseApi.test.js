import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("EnterpriseApiPage exists and wires /enterprise-api endpoints", () => {
  const filePath = path.resolve("src/admin/pages/EnterpriseApiPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function EnterpriseApiPage/);
  assert.match(content, /\/enterprise-api\/clients/);
  assert.match(content, /\/enterprise-api\/analytics/);
});
