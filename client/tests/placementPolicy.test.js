import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("PlacementPolicyPage exists and wires /placement-policies", () => {
  const filePath = path.resolve("src/tpo/pages/PlacementPolicyPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function PlacementPolicyPage/);
  assert.match(content, /\/placement-policies/);
});
