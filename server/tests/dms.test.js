import assert from "node:assert/strict";
import test from "node:test";
import {
  rejectOrRequestCorrection,
  resolveInstituteScope,
  shareDocument,
} from "../src/modules/documents/dms.service.js";

test("resolveInstituteScope throws 403 when institute context is missing", () => {
  assert.throws(() => resolveInstituteScope({ _id: "u1" }), /missing institution context/i);
});

test("rejectOrRequestCorrection requires a mandatory reason", async () => {
  await assert.rejects(
    () => rejectOrRequestCorrection({ user: { institute_id: "inst1" }, documentId: "d1", status: "REJECTED", reason: "" }),
    /Reason is mandatory/i,
  );
});

test("shareDocument requires granted_to_user_id", async () => {
  await assert.rejects(
    () => shareDocument({ user: { _id: "u1", institute_id: "inst1" }, documentId: "d1", payload: {} }),
    /granted_to_user_id is required/i,
  );
});
