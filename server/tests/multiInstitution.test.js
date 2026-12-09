import assert from "node:assert/strict";
import test from "node:test";
import {
  resolveCompanyScope,
  resolveInstituteScope,
} from "../src/modules/multiInstitution/multiInstitution.service.js";

test("resolveCompanyScope throws 403 when company context is missing", () => {
  assert.throws(() => resolveCompanyScope({ _id: "u1" }), /missing company context/i);
});

test("resolveInstituteScope throws 403 when institute context is missing", () => {
  assert.throws(() => resolveInstituteScope({ _id: "u1" }), /missing institution context/i);
});
