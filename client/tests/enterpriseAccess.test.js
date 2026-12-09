import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("EnterpriseAccessPage exists and wires /enterprise-access endpoints", () => {
  const filePath = path.resolve("src/admin/pages/EnterpriseAccessPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function EnterpriseAccessPage/);
  assert.match(content, /\/enterprise-access\/roles/);
  assert.match(content, /\/enterprise-access\/policies/);
  assert.match(content, /\/enterprise-access\/delegations/);
});
