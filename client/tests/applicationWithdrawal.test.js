import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-05 — Client Application Withdrawal Modal & ApplyList Wiring", () => {
  it("wires WithdrawApplicationModal, confirmation dialog, reason, double-submit guard, and WITHDRAWABLE_STATUSES", () => {
    const modalSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/components/WithdrawApplicationModal.jsx"),
      "utf8",
    );
    const applyListSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/pages/ApplyList.jsx"),
      "utf8",
    );

    assert.match(modalSrc, /\/application\/\$\{application\._id\}\/withdraw/);
    assert.match(modalSrc, /Withdraw Application\?/);
    assert.match(modalSrc, /Reason \(optional\)/);
    assert.match(modalSrc, /Withdrawing\.\.\./);
    assert.match(modalSrc, /disabled=\{submitting\}/);
    assert.match(applyListSrc, /WITHDRAWABLE_STATUSES/);
    assert.match(applyListSrc, /Withdraw Application/);
    assert.match(applyListSrc, /WithdrawApplicationModal/);
    assert.match(applyListSrc, /WITHDRAWN/);
  });
});
