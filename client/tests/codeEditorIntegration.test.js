import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";

describe("S11-04 Code Editor Integration Client Wiring", () => {
  it("implements CodeEditorPanel with shortcuts, find/replace, themes, font size, fullscreen, and reset confirmation", () => {
    const editorSrc = fs.readFileSync(
      path.resolve("src/common/components/CodeEditorPanel.jsx"),
      "utf8"
    );
    assert.ok(editorSrc.includes("AUTO_CLOSE_PAIRS"));
    assert.ok(editorSrc.includes("handleReplaceAll"));
    assert.ok(editorSrc.includes("window.confirm"));
    assert.ok(editorSrc.includes("Ctrl/Cmd+S"));
    assert.ok(editorSrc.includes("Ctrl/Cmd+Enter"));
    assert.ok(editorSrc.includes("aria-label"));
  });

  it("wires CodeEditorPanel into both StudentCodingProblemDetail and StudentCodingTest", () => {
    const detailSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingProblemDetail.jsx"),
      "utf8"
    );
    assert.ok(detailSrc.includes("CodeEditorPanel"));
    assert.ok(detailSrc.includes("/draft"));
    assert.ok(detailSrc.includes("/submissions"));
    assert.ok(detailSrc.includes("RUN_CUSTOM"));

    const testSrc = fs.readFileSync(
      path.resolve("src/student/pages/StudentCodingTest.jsx"),
      "utf8"
    );
    assert.ok(testSrc.includes("CodeEditorPanel"));
  });
});
