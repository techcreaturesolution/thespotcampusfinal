import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import {
  CODING_DIFFICULTY_LEVELS,
  filterSubtopicsByTopic,
  filterTopicsByCategory,
} from "../src/utils/codingProblemLibrary.js";

describe("S11-02 Coding Categories, Subtopics & Difficulty Client Helpers & UI Wiring", () => {
  it("exports standardized difficulty levels and cascades topics/subtopics", () => {
    assert.deepEqual(
      CODING_DIFFICULTY_LEVELS.map((d) => d.name),
      ["Easy", "Medium", "Hard"]
    );

    const classifications = [
      { _id: "cat1", type: "CATEGORY", name: "Data Structures" },
      { _id: "top1", type: "TOPIC", name: "Arrays", parent_category_id: "cat1" },
      { _id: "top2", type: "TOPIC", name: "DP", parent_category_id: "cat2" },
      { _id: "sub1", type: "SUBTOPIC", name: "Two Pointers", parent_category_id: "top1" },
    ];

    assert.equal(filterTopicsByCategory(classifications, "cat1").length, 1);
    assert.equal(filterSubtopicsByTopic(classifications, "top1").length, 1);
  });

  it("wires Difficulties tab, Subtopic creation, and combined student filters", () => {
    const managerSrc = fs.readFileSync(
      path.resolve("src/tpo/components/CodingProblemLibraryManager.jsx"),
      "utf8"
    );
    assert.ok(managerSrc.includes("/coding-problems/difficulties"));
    assert.ok(managerSrc.includes("SUBTOPIC"));
    assert.ok(managerSrc.includes("affected_problem_count"));

    const studentLibSrc = fs.readFileSync(
      path.resolve("src/student/pages/preparation/StudentCodingLibrary.jsx"),
      "utf8"
    );
    assert.ok(studentLibSrc.includes("topic_id"));
    assert.ok(studentLibSrc.includes("subtopic_id"));
    assert.ok(studentLibSrc.includes("clearFilters"));
  });
});
