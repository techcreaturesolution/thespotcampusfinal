import test from "node:test";
import assert from "node:assert/strict";

const {
  JUDGE0_LANGUAGE_IDS,
  PISTON_LANGUAGE_MAP,
  checkExecutionProviderHealth,
  normalizePistonResponse,
  resolveExecutionProviderConfig,
} = await import("../src/modules/exam/codeExecution.service.js");

test("resolveExecutionProviderConfig detects piston and judge0-rapidapi", async () => {
  const prevProvider = process.env.CODE_EXECUTION_PROVIDER;
  const prevPiston = process.env.PISTON_API_URL;
  const prevJudge0 = process.env.JUDGE0_API_URL;
  const prevRapidKey = process.env.JUDGE0_RAPIDAPI_KEY;
  const prevRunner = process.env.CODE_EXECUTION_RUNNER_URL;

  try {
    delete process.env.CODE_EXECUTION_RUNNER_URL;
    process.env.CODE_EXECUTION_PROVIDER = "piston";
    process.env.PISTON_API_URL = "https://emkc.org/api/v2/piston/execute";
    assert.equal(resolveExecutionProviderConfig().provider, "piston");
    const health = await checkExecutionProviderHealth();
    assert.equal(health.healthy, true);
    assert.equal(health.provider, "piston");

    process.env.CODE_EXECUTION_PROVIDER = "judge0";
    process.env.JUDGE0_API_URL = "https://judge0-ce.p.rapidapi.com/submissions";
    process.env.JUDGE0_RAPIDAPI_KEY = "dummy-key";
    assert.equal(resolveExecutionProviderConfig().provider, "judge0-rapidapi");
  } finally {
    if (prevProvider !== undefined) process.env.CODE_EXECUTION_PROVIDER = prevProvider;
    else delete process.env.CODE_EXECUTION_PROVIDER;
    if (prevPiston !== undefined) process.env.PISTON_API_URL = prevPiston;
    else delete process.env.PISTON_API_URL;
    if (prevJudge0 !== undefined) process.env.JUDGE0_API_URL = prevJudge0;
    else delete process.env.JUDGE0_API_URL;
    if (prevRapidKey !== undefined) process.env.JUDGE0_RAPIDAPI_KEY = prevRapidKey;
    else delete process.env.JUDGE0_RAPIDAPI_KEY;
    if (prevRunner !== undefined) process.env.CODE_EXECUTION_RUNNER_URL = prevRunner;
    else delete process.env.CODE_EXECUTION_RUNNER_URL;
  }
});

test("normalizePistonResponse handles success, compile error, runtime error, and timeout", () => {
  const ok = normalizePistonResponse({
    run: { code: 0, stdout: "42\n", stderr: "" },
  });
  assert.equal(ok.verdict, null);
  assert.equal(ok.stdout, "42\n");

  const ce = normalizePistonResponse({
    compile: { code: 1, stderr: "SyntaxError: invalid syntax" },
  });
  assert.equal(ce.verdict, "COMPILATION_ERROR");
  assert.match(ce.compile_error, /SyntaxError/);

  const re = normalizePistonResponse({
    run: { code: 1, stderr: "ZeroDivisionError" },
  });
  assert.equal(re.verdict, "RUNTIME_ERROR");
  assert.match(re.runtime_error, /ZeroDivisionError/);

  const tle = normalizePistonResponse({
    run: { code: null, signal: "SIGKILL", message: "Execution timed out" },
  });
  assert.equal(tle.verdict, "TIME_LIMIT_EXCEEDED");
  assert.equal(tle.timed_out, true);
});

test("JUDGE0_LANGUAGE_IDS and PISTON_LANGUAGE_MAP cover all 5 supported languages", () => {
  for (const lang of ["python", "javascript", "cpp", "java", "c"]) {
    assert.ok(Number.isInteger(JUDGE0_LANGUAGE_IDS[lang]));
    assert.ok(PISTON_LANGUAGE_MAP[lang]?.language);
  }
});
