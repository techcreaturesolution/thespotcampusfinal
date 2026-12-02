import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

describe("S6-04 — Client Application Status History Timeline & Wiring", () => {
  it("renders status history endpoint, loading, empty, error, actor, and reason states in ApplicationStatusTimeline and ApplyList", () => {
    const timelineSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/common/components/ApplicationStatusTimeline.jsx"),
      "utf8",
    );
    const applyListSrc = fs.readFileSync(
      path.resolve(__dirname, "../src/student/pages/ApplyList.jsx"),
      "utf8",
    );

    assert.match(timelineSrc, /\/application\/\$\{applicationId\}\/status-history/);
    assert.match(timelineSrc, /Loading application history\.\.\./);
    assert.match(timelineSrc, /No status history available\./);
    assert.match(timelineSrc, /Unable to load application history right now\./);
    assert.match(timelineSrc, /changedByRole/);
    assert.match(timelineSrc, /entry\.reason/);
    assert.match(applyListSrc, /ApplicationStatusTimeline/);
    assert.match(applyListSrc, /Status History/);
  });
});
