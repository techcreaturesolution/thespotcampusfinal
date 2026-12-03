import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  describeDreamPolicy,
  DREAM_POLICY_JOB_SCOPES,
  validateDreamPolicyForm,
} from "../src/utils/dreamCompanyPolicy.js";

describe("S8-07 Client Dream Company Policy Helpers & Route Wiring", () => {
  test("validateDreamPolicyForm validates policy name, date window, and CTC threshold", () => {
    assert.equal(DREAM_POLICY_JOB_SCOPES.length, 3);
    assert.match(validateDreamPolicyForm({ policy_name: "ab" }), /at least 3 characters/i);
    assert.match(
      validateDreamPolicyForm({
        policy_name: "Valid Policy",
        effective_from: "2026-06-10",
        effective_to: "2026-05-01",
      }),
      /Effective To/i,
    );
    assert.match(
      validateDreamPolicyForm({
        policy_name: "Valid Policy",
        package_threshold_enabled: true,
        package_threshold_ctc: 0,
      }),
      /greater than 0/i,
    );
    assert.equal(validateDreamPolicyForm({ policy_name: "Valid Policy" }), "");
  });

  test("describeDreamPolicy formats readable summary", () => {
    const desc = describeDreamPolicy({
      rules: {
        max_dream_offers_accepted: 1,
        allow_dream_after_normal_accept: true,
        package_threshold_enabled: true,
        package_threshold_ctc: 1500000,
      },
    });
    assert.match(desc, /Max 1 dream/i);
    assert.match(desc, /supersedes prior normal/i);
  });

  test("App.jsx wires DreamCompanyPolicyPage at dream-company-policy", () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/App.jsx"),
      "utf8",
    );
    assert.match(appSource, /DreamCompanyPolicyPage/);
    assert.match(appSource, /"dream-company-policy"/);
  });
});
