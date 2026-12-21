import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import {
  CODING_EVALUATION_STATUS,
  CODING_LANGUAGES,
  CODING_VERDICTS,
} from "../../utils/constants.js";
import { BadRequestError } from "../../errors/customErrors.js";

export const SUPPORTED_CODING_LANGUAGES = new Set(Object.values(CODING_LANGUAGES));
export const MAX_SOURCE_CODE_BYTES = 65536; // 64 KB
export const MAX_STDIN_BYTES = 262144; // 256 KB
export const MAX_OUTPUT_CHARS = 10000;

export const JUDGE0_LANGUAGE_IDS = Object.freeze({
  python: 71,
  javascript: 63,
  cpp: 54,
  java: 62,
  c: 50,
});

export const PISTON_LANGUAGE_MAP = Object.freeze({
  python: { language: "python", version: "*", filename: "main.py" },
  javascript: { language: "javascript", version: "*", filename: "index.js" },
  cpp: { language: "c++", version: "*", filename: "main.cpp" },
  java: { language: "java", version: "*", filename: "Main.java" },
  c: { language: "c", version: "*", filename: "main.c" },
});

export function resolveExecutionProviderConfig() {
  const explicit = String(process.env.CODE_EXECUTION_PROVIDER || "").trim().toLowerCase();
  if (explicit === "local_sandbox") {
    return { provider: "local_sandbox", url: "local://sandbox" };
  }
  if (explicit === "piston" && process.env.PISTON_API_URL) {
    return { provider: "piston", url: process.env.PISTON_API_URL };
  }
  if (explicit === "judge0" && process.env.JUDGE0_API_URL) {
    return {
      provider: process.env.JUDGE0_RAPIDAPI_KEY ? "judge0-rapidapi" : "judge0",
      url: process.env.JUDGE0_API_URL,
    };
  }
  if (process.env.CODE_EXECUTION_RUNNER_URL) {
    return { provider: "isolated-http-runner", url: process.env.CODE_EXECUTION_RUNNER_URL };
  }
  if (process.env.JUDGE0_API_URL) {
    return {
      provider: process.env.JUDGE0_RAPIDAPI_KEY ? "judge0-rapidapi" : "judge0",
      url: process.env.JUDGE0_API_URL,
    };
  }
  if (process.env.PISTON_API_URL) {
    return { provider: "piston", url: process.env.PISTON_API_URL };
  }
  return { provider: "unconfigured", url: "" };
}

let customSandboxRunner = null;

/**
 * Allows tests or an external sandbox worker adapter to register an isolated runner.
 * Never executes arbitrary student code in-process.
 */
export function setSandboxRunner(runnerFn) {
  customSandboxRunner = typeof runnerFn === "function" ? runnerFn : null;
}

export function validateCodingLanguage(language, allowedLanguages = []) {
  const normalized = String(language || "").trim().toLowerCase();
  if (!SUPPORTED_CODING_LANGUAGES.has(normalized)) {
    throw new BadRequestError(
      `Unsupported language '${language}'. Allowed: ${[...SUPPORTED_CODING_LANGUAGES].join(", ")}`,
    );
  }
  if (Array.isArray(allowedLanguages) && allowedLanguages.length > 0) {
    const allowedSet = new Set(allowedLanguages.map((l) => String(l).trim().toLowerCase()));
    if (!allowedSet.has(normalized)) {
      throw new BadRequestError(`Language '${normalized}' is not enabled for this coding round`);
    }
  }
  return normalized;
}

export function validateSourceCode(sourceCode) {
  if (typeof sourceCode !== "string" || sourceCode.trim().length === 0) {
    throw new BadRequestError("source_code is required");
  }
  if (Buffer.byteLength(sourceCode, "utf8") > MAX_SOURCE_CODE_BYTES) {
    throw new BadRequestError("source_code exceeds maximum allowed size (64 KB)");
  }
  return sourceCode;
}

export function validateStdinSize(stdin = "") {
  const str = String(stdin || "");
  if (Buffer.byteLength(str, "utf8") > MAX_STDIN_BYTES) {
    throw new BadRequestError("Standard input exceeds maximum allowed size (256 KB)");
  }
  return str;
}

export function normalizeProviderResponse(raw = {}) {
  if (!raw || typeof raw !== "object") {
    throw new BadRequestError("Invalid response from execution provider");
  }
  const statusId = raw?.status?.id;
  let verdict = raw.verdict || null;
  let compileError = raw.compile_error || raw.compile_output || "";
  let runtimeError = raw.runtime_error || raw.stderr || "";
  let timedOut = Boolean(raw.timed_out);
  let memoryExceeded = Boolean(raw.memory_exceeded);

  // Judge0 status ID mapping
  if (statusId !== undefined) {
    if (statusId === 3) verdict = CODING_VERDICTS.ACCEPTED;
    else if (statusId === 4) verdict = CODING_VERDICTS.WRONG_ANSWER;
    else if (statusId === 5) {
      verdict = CODING_VERDICTS.TIME_LIMIT_EXCEEDED;
      timedOut = true;
    } else if (statusId === 6) {
      verdict = CODING_VERDICTS.COMPILATION_ERROR;
    } else if (statusId >= 7 && statusId <= 12) {
      verdict = CODING_VERDICTS.RUNTIME_ERROR;
    } else if (statusId === 13 || statusId === 14) {
      verdict = CODING_VERDICTS.RUNTIME_ERROR;
    }
  }

  return {
    provider_ref: raw.token || raw.provider_ref || raw.job_id || "",
    verdict,
    stdout: String(raw.stdout || "").slice(0, MAX_OUTPUT_CHARS),
    compile_error: compileError ? String(compileError).slice(0, 1000) : "",
    runtime_error: runtimeError ? String(runtimeError).slice(0, 1000) : "",
    timed_out: timedOut,
    memory_exceeded: memoryExceeded,
    runtime_ms: Number(raw.runtime_ms ?? (raw.time ? Number(raw.time) * 1000 : 0)),
    memory_kb: Number(raw.memory_kb ?? raw.memory ?? 0),
    retry_count: Number(raw.retry_count || 0),
  };
}

export function normalizePistonResponse(raw = {}) {
  if (!raw || typeof raw !== "object") {
    throw new BadRequestError("Invalid response from Piston execution provider");
  }
  const compile = raw.compile || null;
  const run = raw.run || {};

  if (compile && compile.code !== 0) {
    return {
      provider_ref: "",
      verdict: CODING_VERDICTS.COMPILATION_ERROR,
      stdout: "",
      compile_error: String(compile.stderr || compile.output || "Compilation failed").slice(0, 1000),
      runtime_error: "",
      timed_out: false,
      memory_exceeded: false,
      runtime_ms: 0,
      memory_kb: 0,
      retry_count: Number(raw.retry_count || 0),
    };
  }

  const timedOut =
    run.signal === "SIGKILL" ||
    /timed?\s*out/i.test(String(run.message || ""));
  let verdict = null;
  if (timedOut) {
    verdict = CODING_VERDICTS.TIME_LIMIT_EXCEEDED;
  } else if (typeof run.code === "number" && run.code !== 0) {
    verdict = CODING_VERDICTS.RUNTIME_ERROR;
  }

  return {
    provider_ref: "",
    verdict,
    stdout: String(run.stdout || "").slice(0, MAX_OUTPUT_CHARS),
    compile_error: "",
    runtime_error:
      verdict === CODING_VERDICTS.RUNTIME_ERROR
        ? String(run.stderr || run.output || "Runtime error").slice(0, 1000)
        : "",
    timed_out: timedOut,
    memory_exceeded: false,
    runtime_ms: 0,
    memory_kb: 0,
    retry_count: Number(raw.retry_count || 0),
  };
}

export async function checkExecutionProviderHealth() {
  if (customSandboxRunner) {
    return {
      healthy: true,
      provider: "isolated-custom-runner",
      mode: "sandbox-adapter",
      checked_at: new Date().toISOString(),
    };
  }
  const resolved = resolveExecutionProviderConfig();
  if (!resolved.url) {
    return {
      healthy: false,
      provider: "unconfigured",
      reason: "Execution provider URL is not configured",
      checked_at: new Date().toISOString(),
    };
  }
  return {
    healthy: true,
    provider: resolved.provider,
    checked_at: new Date().toISOString(),
  };
}

export async function pollProviderExecution({
  runnerUrl,
  token,
  headers = {},
  maxPolls = 10,
  intervalMs = 500,
}) {
  if (!runnerUrl || !token) {
    throw new BadRequestError("runnerUrl and token are required for provider polling");
  }
  const pollUrl = `${runnerUrl.replace(/\/+$/, "")}/${encodeURIComponent(token)}`;
  for (let i = 0; i < maxPolls; i++) {
    const res = await fetch(pollUrl, { method: "GET", headers });
    if (!res.ok) {
      throw new BadRequestError(`Provider polling failed with status ${res.status}`);
    }
    const raw = await res.json();
    const statusId = raw?.status?.id;
    // Judge0: 1 = In Queue, 2 = Processing; terminal >= 3
    if (statusId === undefined || statusId >= 3) {
      return normalizeProviderResponse(raw);
    }
    if (intervalMs > 0) {
      await new Promise((r) => setTimeout(r, intervalMs));
    }
  }
  throw new BadRequestError("Code execution provider polling timed out");
}

async function invokeLocalSandbox({ language, source_code, stdin, time_limit_ms }) {
  const tempDir = await fs.mkdtemp(path.join(os.tmpdir(), "tsc-sandbox-"));
  const timeoutMs = Math.min(Math.max(Number(time_limit_ms) || 2000, 100), 15000);
  try {
    let cmd = "";
    let args = [];
    if (language === "python") {
      const file = path.join(tempDir, "main.py");
      await fs.writeFile(file, source_code, "utf8");
      cmd = process.env.PYTHON_BIN || "python";
      args = [file];
    } else if (language === "javascript") {
      const file = path.join(tempDir, "index.js");
      await fs.writeFile(file, source_code, "utf8");
      cmd = process.execPath;
      args = [file];
    } else {
      throw new BadRequestError(
        `Local dev sandbox supports python and javascript; configure JUDGE0_API_URL for ${language}`,
      );
    }

    const started = Date.now();
    return await new Promise((resolve) => {
      const child = spawn(cmd, args, {
        cwd: tempDir,
        env: {}, // Zero secrets/env vars exposed to student code
        stdio: ["pipe", "pipe", "pipe"],
      });
      let stdout = "";
      let stderr = "";
      let timedOut = false;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill("SIGKILL");
      }, timeoutMs);

      child.stdout.on("data", (chunk) => {
        if (stdout.length < MAX_OUTPUT_CHARS) stdout += chunk.toString("utf8");
      });
      child.stderr.on("data", (chunk) => {
        if (stderr.length < 2000) stderr += chunk.toString("utf8");
      });
      child.on("error", (err) => {
        clearTimeout(timer);
        resolve({
          provider_ref: "local-sandbox",
          verdict: CODING_VERDICTS.RUNTIME_ERROR,
          stdout: "",
          compile_error: "",
          runtime_error: String(err.message || "Sandbox spawn failed").slice(0, 1000),
          timed_out: false,
          memory_exceeded: false,
          runtime_ms: Date.now() - started,
          memory_kb: 0,
          retry_count: 0,
        });
      });
      child.on("close", (code) => {
        clearTimeout(timer);
        const runtimeMs = Date.now() - started;
        let verdict = null;
        if (timedOut) verdict = CODING_VERDICTS.TIME_LIMIT_EXCEEDED;
        else if (code !== 0) verdict = CODING_VERDICTS.RUNTIME_ERROR;

        resolve({
          provider_ref: "local-sandbox",
          verdict,
          stdout: stdout.slice(0, MAX_OUTPUT_CHARS),
          compile_error: "",
          runtime_error: verdict === CODING_VERDICTS.RUNTIME_ERROR ? stderr.slice(0, 1000) : "",
          timed_out: timedOut,
          memory_exceeded: false,
          runtime_ms: runtimeMs,
          memory_kb: 0,
          retry_count: 0,
        });
      });

      if (stdin) child.stdin.write(String(stdin));
      child.stdin.end();
    });
  } finally {
    await fs.rm(tempDir, { recursive: true, force: true }).catch(() => {});
  }
}

async function invokeIsolatedRunner({
  language,
  provider_language_id,
  source_code,
  stdin,
  time_limit_ms,
  memory_limit_kb,
}) {
  validateStdinSize(stdin);
  // Zero secrets/env/hidden metadata ever passed into sandbox payload
  const sandboxPayload = {
    language,
    ...(provider_language_id ? { language_id: provider_language_id } : {}),
    source_code,
    stdin: String(stdin || ""),
    time_limit_ms: Math.min(Math.max(Number(time_limit_ms) || 2000, 100), 15000),
    memory_limit_kb: Math.min(Math.max(Number(memory_limit_kb) || 262144, 16384), 1048576),
  };

  if (customSandboxRunner) {
    const raw = await customSandboxRunner(sandboxPayload);
    return normalizeProviderResponse(raw);
  }

  const resolved = resolveExecutionProviderConfig();
  if (!resolved.url) {
    throw new BadRequestError(
      "Isolated code execution sandbox is not configured (CODE_EXECUTION_PROVIDER / JUDGE0_API_URL missing)",
    );
  }

  if (resolved.provider === "local_sandbox") {
    return invokeLocalSandbox({
      language,
      source_code,
      stdin: sandboxPayload.stdin,
      time_limit_ms: sandboxPayload.time_limit_ms,
    });
  }

  const runnerUrl = resolved.url;
  const headers = { "Content-Type": "application/json" };
  let requestBody = sandboxPayload;

  if (resolved.provider === "piston") {
    const pistonLang = PISTON_LANGUAGE_MAP[language] || {
      language,
      version: "*",
      filename: "main.txt",
    };
    requestBody = {
      language: pistonLang.language,
      version: pistonLang.version,
      files: [{ name: pistonLang.filename, content: source_code }],
      stdin: sandboxPayload.stdin,
      compile_timeout: Math.min(sandboxPayload.time_limit_ms + 5000, 15000),
      run_timeout: sandboxPayload.time_limit_ms,
    };
  } else if (resolved.provider === "judge0" || resolved.provider === "judge0-rapidapi") {
    if (process.env.JUDGE0_RAPIDAPI_KEY) {
      headers["X-RapidAPI-Key"] = process.env.JUDGE0_RAPIDAPI_KEY;
      headers["X-RapidAPI-Host"] =
        process.env.JUDGE0_RAPIDAPI_HOST || "judge0-ce.p.rapidapi.com";
    } else if (process.env.JUDGE0_API_KEY) {
      headers["X-Auth-Token"] = process.env.JUDGE0_API_KEY;
    }
    const judge0LangId =
      JUDGE0_LANGUAGE_IDS[language] ||
      (Number.isInteger(Number(provider_language_id)) ? Number(provider_language_id) : undefined);
    requestBody = {
      source_code,
      ...(judge0LangId ? { language_id: judge0LangId } : {}),
      stdin: sandboxPayload.stdin,
      cpu_time_limit: Math.max(1, Math.ceil(sandboxPayload.time_limit_ms / 1000)),
      memory_limit: sandboxPayload.memory_limit_kb,
    };
  } else if (process.env.CODE_EXECUTION_API_KEY) {
    headers["x-api-key"] = process.env.CODE_EXECUTION_API_KEY;
  }

  const maxAttempts = 3;
  let lastErr = null;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), sandboxPayload.time_limit_ms + 5000);
    try {
      const response = await fetch(runnerUrl, {
        method: "POST",
        headers,
        body: JSON.stringify(requestBody),
        signal: controller.signal,
      });
      if (response.status >= 500) {
        lastErr = new BadRequestError(`Execution provider unavailable (${response.status})`);
        continue;
      }
      if (!response.ok) {
        throw new BadRequestError(`Sandbox execution failed with status ${response.status}`);
      }
      const json = await response.json();
      if (resolved.provider === "piston") {
        const normalizedPiston = normalizePistonResponse(json);
        normalizedPiston.retry_count = attempt;
        return normalizedPiston;
      }
      if (json?.token && (json?.status?.id === 1 || json?.status?.id === 2)) {
        const polled = await pollProviderExecution({
          runnerUrl,
          token: json.token,
          headers,
        });
        polled.retry_count = attempt;
        return polled;
      }
      const normalized = normalizeProviderResponse(json);
      normalized.retry_count = attempt;
      return normalized;
    } catch (err) {
      if (err instanceof BadRequestError && !err.message.includes("unavailable")) {
        throw err;
      }
      lastErr = err;
    } finally {
      clearTimeout(timeoutId);
    }
  }
  throw lastErr || new BadRequestError("Code execution provider request failed after retries");
}

export function compareOutputs(actual = "", expected = "", { mode = "TRIM", tolerance = 1e-6 } = {}) {
  const normActual = String(actual || "").replace(/\r\n/g, "\n");
  const normExpected = String(expected || "").replace(/\r\n/g, "\n");

  if (mode === "STRICT") {
    return normActual === normExpected;
  }
  if (mode === "CASE_INSENSITIVE") {
    return normActual.trim().toLowerCase() === normExpected.trim().toLowerCase();
  }
  if (mode === "NUMERIC_TOLERANCE") {
    const aTokens = normActual.trim().split(/\s+/).filter(Boolean);
    const eTokens = normExpected.trim().split(/\s+/).filter(Boolean);
    if (aTokens.length !== eTokens.length) return false;
    for (let i = 0; i < aTokens.length; i++) {
      const aNum = Number(aTokens[i]);
      const eNum = Number(eTokens[i]);
      if (Number.isFinite(aNum) && Number.isFinite(eNum)) {
        if (Math.abs(aNum - eNum) > Number(tolerance ?? 1e-6)) return false;
      } else if (aTokens[i] !== eTokens[i]) {
        return false;
      }
    }
    return true;
  }
  // Default: TRIM
  return normActual.trim() === normExpected.trim();
}

/**
 * Evaluates source code against a list of test cases in an isolated runner.
 * Never exposes hidden test inputs/expected outputs in returned summaries.
 */
export async function executeAndEvaluateTestCases({
  language,
  sourceCode,
  problem,
  testCases = [],
  includeSampleDetails = false,
}) {
  validateCodingLanguage(language, problem?.supported_languages || []);
  validateSourceCode(sourceCode);

  const activeCases = (Array.isArray(testCases) ? testCases : []).filter((tc) => tc.is_active !== false);
  if (activeCases.length === 0) {
    throw new BadRequestError("No active test cases configured for evaluation");
  }

  let passedCount = 0;
  let totalWeight = 0;
  let earnedWeight = 0;
  let maxRuntimeMs = 0;
  let maxMemoryKb = 0;
  let compileOutput = "";
  let overallVerdict = CODING_VERDICTS.ACCEPTED;
  const sampleResults = [];
  const publicResults = [];
  let hiddenTotal = 0;
  let hiddenPassed = 0;
  let hiddenFailed = 0;

  const comparisonMode = problem?.output_comparison_mode || "TRIM";
  const numericTolerance = problem?.numeric_tolerance ?? 1e-6;
  const scoringMode = problem?.scoring_mode || "PARTIAL";

  for (const tc of activeCases) {
    const weight = Number(tc.weight ?? 1);
    totalWeight += weight;

    const execRes = await invokeIsolatedRunner({
      language,
      source_code: sourceCode,
      stdin: tc.input || "",
      time_limit_ms: tc.time_limit_ms || problem?.time_limit_ms || 2000,
      memory_limit_kb: tc.memory_limit_kb || problem?.memory_limit_kb || 262144,
    });

    maxRuntimeMs = Math.max(maxRuntimeMs, Number(execRes?.runtime_ms || 0));
    maxMemoryKb = Math.max(maxMemoryKb, Number(execRes?.memory_kb || 0));

    let caseVerdict = null;
    if (execRes?.compile_error || execRes?.verdict === CODING_VERDICTS.COMPILATION_ERROR) {
      caseVerdict = CODING_VERDICTS.COMPILATION_ERROR;
      compileOutput = String(execRes.compile_error || "").slice(0, 1000);
    } else if (execRes?.timed_out || execRes?.verdict === CODING_VERDICTS.TIME_LIMIT_EXCEEDED) {
      caseVerdict = CODING_VERDICTS.TIME_LIMIT_EXCEEDED;
    } else if (execRes?.memory_exceeded || execRes?.verdict === CODING_VERDICTS.MEMORY_LIMIT_EXCEEDED) {
      caseVerdict = CODING_VERDICTS.MEMORY_LIMIT_EXCEEDED;
    } else if (execRes?.runtime_error || execRes?.verdict === CODING_VERDICTS.RUNTIME_ERROR) {
      caseVerdict = CODING_VERDICTS.RUNTIME_ERROR;
    } else if (
      compareOutputs(execRes?.stdout, tc.expected_output, {
        mode: comparisonMode,
        tolerance: numericTolerance,
      })
    ) {
      caseVerdict = CODING_VERDICTS.ACCEPTED;
    } else {
      caseVerdict = CODING_VERDICTS.WRONG_ANSWER;
    }

    const passed = caseVerdict === CODING_VERDICTS.ACCEPTED;
    if (passed) {
      passedCount += 1;
      earnedWeight += weight;
    } else if (overallVerdict === CODING_VERDICTS.ACCEPTED) {
      overallVerdict = caseVerdict;
    }

    const isHidden = tc.type === "HIDDEN" || (!tc.is_sample && tc.type !== "PUBLIC" && tc.type !== "SAMPLE");
    if (isHidden) {
      hiddenTotal += 1;
      if (passed) hiddenPassed += 1;
      else hiddenFailed += 1;
    } else {
      publicResults.push({
        test_case_id: tc._id ? String(tc._id) : undefined,
        name: tc.name || "",
        type: tc.type || (tc.is_sample ? "SAMPLE" : "PUBLIC"),
        passed,
        verdict: caseVerdict,
        runtime_ms: Number(execRes?.runtime_ms || 0),
        memory_kb: Number(execRes?.memory_kb || 0),
        input: tc.input,
        expected_output: tc.expected_output,
        actual_output: String(execRes?.stdout || "").slice(0, 1000),
      });
    }

    if (includeSampleDetails && tc.is_sample) {
      sampleResults.push({
        passed,
        verdict: caseVerdict,
        input: tc.input,
        expected_output: tc.expected_output,
        actual_output: String(execRes?.stdout || "").slice(0, 1000),
      });
    }

    if (caseVerdict === CODING_VERDICTS.COMPILATION_ERROR) {
      break;
    }
  }

  const maxScore = Number(problem?.marks || 10);
  let score = 0;
  if (scoringMode === "ALL_OR_NOTHING") {
    score = passedCount === activeCases.length ? maxScore : 0;
  } else {
    score = totalWeight > 0 ? Math.round(((earnedWeight / totalWeight) * maxScore) * 100) / 100 : 0;
  }
  score = Math.min(score, maxScore);

  return {
    execution_status:
      overallVerdict === CODING_VERDICTS.COMPILATION_ERROR
        ? CODING_EVALUATION_STATUS.FAILED
        : CODING_EVALUATION_STATUS.EVALUATED,
    evaluation_status: CODING_EVALUATION_STATUS.EVALUATED,
    verdict: overallVerdict,
    score,
    max_score: maxScore,
    scoring_mode: scoringMode,
    passed_test_cases: passedCount,
    total_test_cases: activeCases.length,
    compile_output: compileOutput,
    runtime_ms: maxRuntimeMs,
    memory_kb: maxMemoryKb,
    sample_results: includeSampleDetails ? sampleResults : undefined,
    public_results: publicResults,
    hidden_summary: {
      total: hiddenTotal,
      passed: hiddenPassed,
      failed: hiddenFailed,
    },
  };
}

/**
 * Executes source code against a single custom stdin input in the isolated runner.
 */
export async function executeCustomInput({
  language,
  sourceCode,
  problem,
  customInput = "",
}) {
  validateCodingLanguage(language, problem?.supported_languages || []);
  validateSourceCode(sourceCode);

  const execRes = await invokeIsolatedRunner({
    language,
    source_code: sourceCode,
    stdin: String(customInput || ""),
    time_limit_ms: problem?.time_limit_ms || 2000,
    memory_limit_kb: problem?.memory_limit_kb || 262144,
  });

  let verdict = execRes?.verdict || CODING_VERDICTS.ACCEPTED;
  let compileOutput = "";
  let stderr = "";

  if (execRes?.compile_error) {
    verdict = CODING_VERDICTS.COMPILATION_ERROR;
    compileOutput = String(execRes.compile_error).slice(0, 1000);
  } else if (execRes?.timed_out) {
    verdict = CODING_VERDICTS.TIME_LIMIT_EXCEEDED;
  } else if (execRes?.memory_exceeded) {
    verdict = CODING_VERDICTS.MEMORY_LIMIT_EXCEEDED;
  } else if (execRes?.runtime_error) {
    verdict = CODING_VERDICTS.RUNTIME_ERROR;
    stderr = String(execRes.runtime_error).slice(0, 1000);
  }

  return {
    execution_status:
      verdict === CODING_VERDICTS.COMPILATION_ERROR
        ? CODING_EVALUATION_STATUS.FAILED
        : CODING_EVALUATION_STATUS.EVALUATED,
    verdict,
    stdout: String(execRes?.stdout || "").slice(0, 2000),
    stderr,
    compile_output: compileOutput,
    runtime_ms: Number(execRes?.runtime_ms || 0),
    memory_kb: Number(execRes?.memory_kb || 0),
  };
}
