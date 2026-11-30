import test from "node:test";
import assert from "node:assert/strict";
import {
  COMPANY_SEARCH_SORT_MAP,
  parseDateBoundary,
  parseMultiValues,
} from "../src/modules/company/company.master.service.js";

test("S2-09 parseMultiValues normalizes CSV and array filters cleanly", () => {
  assert.deepEqual(parseMultiValues("Startup, Private, Startup "), ["Startup", "Private"]);
  assert.deepEqual(parseMultiValues(["IT", " FinTech ", ""]), ["IT", "FinTech"]);
  assert.deepEqual(parseMultiValues(""), []);
});

test("S2-09 parseDateBoundary uses canonical UTC day bounds and rejects invalid dates", () => {
  const start = parseDateBoundary("2026-05-10", { endOfDay: false, label: "created_from" });
  const end = parseDateBoundary("2026-05-10", { endOfDay: true, label: "created_to" });
  assert.equal(start.toISOString(), "2026-05-10T00:00:00.000Z");
  assert.equal(end.toISOString(), "2026-05-10T23:59:59.999Z");
  assert.throws(() => parseDateBoundary("not-a-date", { label: "created_from" }), { statusCode: 400 });
});

test("S2-09 COMPANY_SEARCH_SORT_MAP enforces strict allowlist with _id deterministic tie-breakers", () => {
  for (const spec of Object.values(COMPANY_SEARCH_SORT_MAP)) {
    assert.ok(Object.prototype.hasOwnProperty.call(spec, "_id"));
  }
  assert.equal(COMPANY_SEARCH_SORT_MAP.company_password, undefined);
});
