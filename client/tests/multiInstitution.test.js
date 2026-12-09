import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";

test("MultiInstitutionCampaignsPage exists and wires /multi-institution/campaigns", () => {
  const filePath = path.resolve("src/recruiter/pages/MultiInstitutionCampaignsPage.jsx");
  const content = fs.readFileSync(filePath, "utf8");
  assert.match(content, /export default function MultiInstitutionCampaignsPage/);
  assert.match(content, /\/multi-institution\/campaigns/);
});
