import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  GD_ASSIGNMENT_MODE_OPTIONS,
  validateGdConfigForm,
} from "../src/utils/gdRound.js";

describe("S7-05 Client GD Round Helpers", () => {
  it("validates GD round config and assignment modes", () => {
    assert.equal(GD_ASSIGNMENT_MODE_OPTIONS.length, 3);
    assert.equal(validateGdConfigForm({ title: "", discussion_duration_minutes: 20 }).valid, false);
    assert.equal(
      validateGdConfigForm({ title: "GD", min_participants_per_group: 8, max_participants_per_group: 4 }).valid,
      false,
    );
    assert.equal(
      validateGdConfigForm({
        title: "Campus GD",
        prep_time_minutes: 5,
        discussion_duration_minutes: 20,
        min_participants_per_group: 4,
        max_participants_per_group: 8,
      }).valid,
      true,
    );
  });
});
