import test, { describe } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  getJoiningStatusBadgeClass,
  JOINING_STATUS_OPTIONS,
  NON_JOINING_REASON_OPTIONS,
  validateJoiningUpdateForm,
} from "../src/utils/joiningStatus.js";

describe("S8-06 Client Joining Status Helpers & Route Wiring", () => {
  test("validateJoiningUpdateForm enforces status-specific dates and reasons", () => {
    assert.ok(JOINING_STATUS_OPTIONS.includes("JOINED"));
    assert.ok(NON_JOINING_REASON_OPTIONS.length >= 5);

    assert.match(
      validateJoiningUpdateForm({ status: "JOINED", joining_date: "" }),
      /joining date is required/i,
    );
    assert.match(
      validateJoiningUpdateForm({
        status: "DEFERRED",
        expected_joining_date: "2026-08-01",
        deferment_reason: "no",
      }),
      /Deferment reason/i,
    );
    assert.match(
      validateJoiningUpdateForm({ status: "NOT_JOINED", non_joining_reason: "" }),
      /Non-joining reason/i,
    );
    assert.equal(
      validateJoiningUpdateForm({ status: "JOINED", joining_date: "2026-07-15" }),
      "",
    );
  });

  test("getJoiningStatusBadgeClass maps joining statuses cleanly", () => {
    assert.match(getJoiningStatusBadgeClass("JOINED"), /emerald/);
    assert.match(getJoiningStatusBadgeClass("DEFERRED"), /amber/);
    assert.match(getJoiningStatusBadgeClass("NOT_JOINED"), /rose/);
  });

  test("App.jsx wires JoiningDashboardPage and StudentJoiningPage routes", () => {
    const appSource = fs.readFileSync(
      path.resolve(process.cwd(), "src/App.jsx"),
      "utf8",
    );
    assert.match(appSource, /JoiningDashboardPage/);
    assert.match(appSource, /StudentJoiningPage/);
    assert.match(appSource, /"joining-status"/);
    assert.match(appSource, /"student\/joining"/);
  });
});
