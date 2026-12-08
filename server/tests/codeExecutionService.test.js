import { afterEach, beforeEach, describe, it } from "node:test";
import assert from "node:assert/strict";
import mongoose from "mongoose";
import tbl_coding_problem, {
  tbl_coding_execution_job,
  tbl_coding_practice_submission,
  tbl_coding_problem_test_case,
  tbl_coding_problem_version,
} from "../src/modules/codingProblem/codingProblem.model.js";
import {
  MAX_SOURCE_CODE_BYTES,
  MAX_STDIN_BYTES,
  checkExecutionProviderHealth,
  normalizeProviderResponse,
  pollProviderExecution,
  setSandboxRunner,
  validateStdinSize,
} from "../src/modules/exam/codeExecution.service.js";
import {
  cancelExecutionJob,
  createCodingProblem,
  getExecutionJobStatus,
  getExecutionMetrics,
  runCodingProblemPractice,
} from "../src/modules/codingProblem/codingProblem.service.js";

const oid = () => new mongoose.Types.ObjectId();

function createStore() {
  const problems = [];
  const jobs = [];
  const submissions = [];
  const testCases = [];
  const versions = [];

  const matchesFilter = (doc, filter = {}) => {
    for (const [k, v] of Object.entries(filter)) {
      if (k === "$or") {
        if (!v.some((sub) => matchesFilter(doc, sub))) return false;
      } else if (v && typeof v === "object" && !Array.isArray(v) && !(v instanceof mongoose.Types.ObjectId)) {
        if ("$ne" in v && String(doc[k]) === String(v.$ne)) return false;
        if ("$in" in v && !v.$in.map(String).includes(String(doc[k]))) return false;
      } else {
        if (String(doc[k] ?? "") !== String(v ?? "")) return false;
      }
    }
    return true;
  };

  const makeChain = (arr) => {
    let data = [...arr];
    const chain = {
      sort() { return chain; },
      skip(n) { data = data.slice(n); return chain; },
      limit(n) { data = data.slice(0, n); return chain; },
      select() { return chain; },
      lean: async () => data.map((d) => ({ ...d })),
      then: (res, rej) => Promise.resolve(data).then(res, rej),
    };
    return chain;
  };

  return {
    jobs,
    installMocks(originals) {
      const patch = (model, arr) => {
        originals.push([model, "find", model.find]);
        originals.push([model, "findOne", model.findOne]);
        originals.push([model, "create", model.create]);
        originals.push([model, "findOneAndUpdate", model.findOneAndUpdate]);

        model.find = (filter = {}) => makeChain(arr.filter((d) => matchesFilter(d, filter)));
        model.findOne = (filter = {}) => {
          const found = arr.find((d) => matchesFilter(d, filter));
          return {
            lean: async () => (found ? { ...found } : null),
            then: (res, rej) => Promise.resolve(found || null).then(res, rej),
          };
        };
        model.create = async (payload) => {
          const doc = { _id: oid(), createdAt: new Date(), updatedAt: new Date(), is_deleted: false, ...payload };
          arr.push(doc);
          return doc;
        };
        model.findOneAndUpdate = async (filter, update) => {
          const idx = arr.findIndex((d) => matchesFilter(d, filter));
          if (idx >= 0) {
            arr[idx] = { ...arr[idx], ...update, updatedAt: new Date() };
            return arr[idx];
          }
          const created = { _id: oid(), ...update, createdAt: new Date(), updatedAt: new Date() };
          arr.push(created);
          return created;
        };
      };

      patch(tbl_coding_problem, problems);
      patch(tbl_coding_execution_job, jobs);
      patch(tbl_coding_practice_submission, submissions);
      patch(tbl_coding_problem_test_case, testCases);
      patch(tbl_coding_problem_version, versions);
    },
  };
}

describe("S11-06 Code Execution Service Integration", () => {
  let originals;
  let store;
  const instA = oid();
  const tpoActor = { userId: oid(), role: "TPO", instituteId: instA };
  const stuA1 = { userId: oid(), role: "Student", instituteId: instA };
  const stuA2 = { userId: oid(), role: "Student", instituteId: instA };

  beforeEach(() => {
    originals = [];
    store = createStore();
    store.installMocks(originals);
    setSandboxRunner(async ({ stdin }) => ({
      token: "j0_tok_123",
      status: { id: 3, description: "Accepted" },
      stdout: stdin.trim() === "1 2" ? "3" : "ok",
      time: "0.015",
      memory: 2048,
    }));
  });

  afterEach(() => {
    setSandboxRunner(null);
    for (const [model, method, fn] of originals) {
      model[method] = fn;
    }
  });

  it("normalizes Judge0 & custom runner responses, validates stdin/code limits, and reports provider health", async () => {
    const health = await checkExecutionProviderHealth();
    assert.equal(health.healthy, true);

    const tle = normalizeProviderResponse({ status: { id: 5 }, time: "2.001" });
    assert.equal(tle.verdict, "TIME_LIMIT_EXCEEDED");

    const ce = normalizeProviderResponse({ status: { id: 6 }, compile_output: "err" });
    assert.equal(ce.verdict, "COMPILATION_ERROR");

    assert.throws(
      () => validateStdinSize("x".repeat(MAX_STDIN_BYTES + 1)),
      /Standard input exceeds maximum/
    );

    // Controlled provider polling stops on terminal status
    const origFetch = globalThis.fetch;
    let pollCalls = 0;
    globalThis.fetch = async () => {
      pollCalls += 1;
      return {
        ok: true,
        json: async () =>
          pollCalls < 2
            ? { token: "tok1", status: { id: 2, description: "Processing" } }
            : { token: "tok1", status: { id: 3, description: "Accepted" }, stdout: "42" },
      };
    };
    try {
      const polled = await pollProviderExecution({
        runnerUrl: "https://judge0.example/submissions",
        token: "tok1",
        maxPolls: 5,
        intervalMs: 0,
      });
      assert.equal(pollCalls, 2);
      assert.equal(polled.verdict, "ACCEPTED");
      assert.equal(polled.stdout, "42");
    } finally {
      globalThis.fetch = origFetch;
    }
  });

  it("tracks execution jobs, supports async queueing & cancellation, enforces IDOR isolation, and aggregates metrics", async () => {
    const { problem } = await createCodingProblem(
      {
        title: "Exec Service Test",
        slug: "exec-service-test",
        description: "Desc",
        statement: "Stmt",
        supported_languages: ["python"],
        test_cases: [{ type: "SAMPLE", input: "1 2", expected_output: "3", order: 1 }],
        status: "PUBLISHED",
      },
      tpoActor
    );

    // Oversized source code rejected
    await assert.rejects(
      () =>
        runCodingProblemPractice(
          problem._id,
          { language: "python", source_code: "a".repeat(MAX_SOURCE_CODE_BYTES + 1), mode: "RUN_SAMPLE" },
          stuA1
        ),
      /exceeds maximum allowed size/
    );

    // Sync execution records COMPLETED job
    const syncRes = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print(3)", mode: "RUN_SAMPLE" },
      stuA1
    );
    assert.equal(syncRes.verdict, "ACCEPTED");
    assert.ok(syncRes.job_id.startsWith("exec_"));

    const jobStatus = await getExecutionJobStatus(syncRes.job_id, stuA1);
    assert.equal(jobStatus.job.status, "COMPLETED");

    // IDOR: stuA2 cannot view stuA1's execution job
    await assert.rejects(() => getExecutionJobStatus(syncRes.job_id, stuA2), /Unauthorized access/);

    // Async execution queues job and returns immediately
    const asyncRes = await runCodingProblemPractice(
      problem._id,
      { language: "python", source_code: "print(3)", mode: "RUN_CUSTOM", custom_input: "1 2", async: true },
      stuA1
    );
    assert.equal(asyncRes.async, true);
    assert.equal(asyncRes.status, "QUEUED");

    // Cancel queued job
    const cancelled = await cancelExecutionJob(asyncRes.job_id, stuA1);
    assert.equal(cancelled.job.status, "CANCELLED");

    // Metrics for TPO (1 failed oversized + 1 completed + 1 cancelled = 3)
    const metrics = await getExecutionMetrics({}, tpoActor);
    assert.equal(metrics.total_jobs, 3);
    assert.equal(metrics.completed_jobs, 1);
    assert.equal(metrics.failed_jobs, 1);
    assert.equal(metrics.cancelled_jobs, 1);

    // Student cannot access operational metrics
    await assert.rejects(() => getExecutionMetrics({}, stuA1), /Only authorized managers/);
  });
});
