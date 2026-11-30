import test from "node:test";
import assert from "node:assert/strict";
import {
  COMPANY_LIFECYCLE_ACTIONS,
  COMPANY_LIFECYCLE_TRANSITION_MATRIX,
  COMPANY_MASTER_STATUS,
} from "../src/utils/constants.js";
import { ALLOWED_STATUS_TRANSITIONS } from "../src/modules/company/company.master.service.js";

test("S2-08 Lifecycle state machine centralizes valid states, actions, and role constraints", () => {
  assert.deepEqual(Object.values(COMPANY_MASTER_STATUS), [
    "Active",
    "Inactive",
    "Suspended",
    "Archived",
  ]);
  // S2-01 compatibility: normal PATCH /:id/status still treats Archived as terminal
  assert.deepEqual(ALLOWED_STATUS_TRANSITIONS[COMPANY_MASTER_STATUS.ARCHIVED], []);

  // Dedicated RESTORE action explicitly targets Archived -> Inactive by Admin with reason
  const restoreRule = COMPANY_LIFECYCLE_TRANSITION_MATRIX[COMPANY_LIFECYCLE_ACTIONS.RESTORE];
  assert.deepEqual(restoreRule.fromStates, [COMPANY_MASTER_STATUS.ARCHIVED]);
  assert.equal(restoreRule.toState, COMPANY_MASTER_STATUS.INACTIVE);
  assert.deepEqual(restoreRule.allowedRoles, ["Admin"]);
  assert.equal(restoreRule.requiresReason, true);

  // Suspend and Archive require mandatory reason & Admin authority
  assert.equal(COMPANY_LIFECYCLE_TRANSITION_MATRIX[COMPANY_LIFECYCLE_ACTIONS.SUSPEND].requiresReason, true);
  assert.equal(COMPANY_LIFECYCLE_TRANSITION_MATRIX[COMPANY_LIFECYCLE_ACTIONS.ARCHIVE].requiresReason, true);
  assert.deepEqual(COMPANY_LIFECYCLE_TRANSITION_MATRIX[COMPANY_LIFECYCLE_ACTIONS.SUSPEND].allowedRoles, ["Admin"]);
});
