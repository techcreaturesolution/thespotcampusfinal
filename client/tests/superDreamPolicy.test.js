import test, { describe } from "node:test";
import assert from "node:assert/strict";
import {
  describeDreamPolicy,
  validateDreamPolicyForm,
} from "../src/utils/dreamCompanyPolicy.js";

describe("S8-08 Client Super Dream Policy Helpers", () => {
  test("validateDreamPolicyForm validates Super Dream CTC threshold", () => {
    assert.match(
      validateDreamPolicyForm({
        policy_name: "2026 Super Dream Policy",
        super_dream_package_threshold_enabled: true,
        super_dream_package_threshold_ctc: 0,
      }),
      /Super Dream CTC threshold/i,
    );

    assert.equal(
      validateDreamPolicyForm({
        policy_name: "2026 Super Dream Policy",
        super_dream_package_threshold_enabled: true,
        super_dream_package_threshold_ctc: 2500000,
      }),
      "",
    );
  });

  test("describeDreamPolicy includes Super Dream rules and threshold", () => {
    const desc = describeDreamPolicy({
      rules: {
        max_dream_offers_accepted: 1,
        max_super_dream_offers_accepted: 1,
        allow_super_dream_after_dream_accept: true,
        super_dream_package_threshold_enabled: true,
        super_dream_package_threshold_ctc: 2500000,
      },
    });
    assert.match(desc, /Super Dream supersedes Dream/i);
    assert.match(desc, /Super Dream CTC >=/i);
  });
});
