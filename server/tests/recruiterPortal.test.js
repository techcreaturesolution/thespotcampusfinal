import assert from "node:assert/strict";
import test from "node:test";
import {
  assertRecruiterPermission,
  resolveRecruiterContext,
} from "../src/modules/recruiterPortal/recruiterPortal.service.js";

test("resolveRecruiterContext throws 403 when company or institute context is missing", () => {
  assert.throws(() => resolveRecruiterContext({ _id: "u1" }), /verified company and institution/i);
});

test("assertRecruiterPermission enforces active membership and granular permissions", () => {
  assert.throws(
    () => assertRecruiterPermission({ status: "SUSPENDED", team_role: "RECRUITER" }, "VIEW_APPLICATIONS"),
    /Active company membership required/i,
  );
  assert.throws(
    () => assertRecruiterPermission({ status: "ACTIVE", team_role: "READ_ONLY_VIEWER", permissions: [] }, "CREATE_JOB"),
    /Missing recruiter permission/i,
  );
  assert.equal(assertRecruiterPermission({ status: "ACTIVE", team_role: "COMPANY_ADMIN", permissions: [] }, "ANY"), true);
});

import { updateTeamMemberPermissions } from "../src/modules/recruiterPortal/recruiterPortal.service.js";
import { tbl_recruiter_company_membership } from "../src/modules/recruiterPortal/recruiterPortal.model.js";

test("updateTeamMemberPermissions rejects non-COMPANY_ADMIN actors", async () => {
  const origFindOne = tbl_recruiter_company_membership.findOne;
  tbl_recruiter_company_membership.findOne = async () => ({
    _id: "m1",
    team_role: "RECRUITER",
    status: "ACTIVE",
  });
  try {
    await assert.rejects(
      () =>
        updateTeamMemberPermissions({
          user: { _id: "u1", company_id: "c1", institute_id: "i1" },
          memberId: "m2",
          permissions: ["VIEW_APPLICATIONS"],
        }),
      /Only an active COMPANY_ADMIN can update recruiter team permissions/i,
    );
  } finally {
    tbl_recruiter_company_membership.findOne = origFindOne;
  }
});
