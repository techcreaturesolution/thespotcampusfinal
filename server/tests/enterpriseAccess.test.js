import assert from "node:assert/strict";
import test from "node:test";
import {
  createDelegation,
  resolveInstituteScope,
  upsertRolePermissions,
} from "../src/modules/enterpriseAccess/enterpriseAccess.service.js";

test("resolveInstituteScope enforces institution context for non-SuperAdmin", () => {
  assert.throws(() => resolveInstituteScope({ _id: "u1", role: "Admin" }), /missing institution context/i);
  assert.equal(resolveInstituteScope({ _id: "u1", role: "SuperAdmin" }), null);
});

test("upsertRolePermissions prevents non-SuperAdmin from modifying SuperAdmin role", async () => {
  await assert.rejects(
    () => upsertRolePermissions({ user: { _id: "u1", role: "Admin", institute_id: "inst1" }, roleName: "SuperAdmin" }),
    /Only SuperAdmin can modify SuperAdmin role permissions/i,
  );
});

test("createDelegation requires future expiry and mandatory reason", async () => {
  await assert.rejects(
    () =>
      createDelegation({
        user: { _id: "u1", role: "Admin", institute_id: "inst1" },
        payload: { grantee_id: "u2", expires_at: "2020-01-01T00:00:00Z", reason: "test" },
      }),
    /Valid future expires_at/i,
  );
  await assert.rejects(
    () =>
      createDelegation({
        user: { _id: "u1", role: "Admin", institute_id: "inst1" },
        payload: { grantee_id: "u2", expires_at: "2099-01-01T00:00:00Z", reason: "" },
      }),
    /Delegation reason is mandatory/i,
  );
});
