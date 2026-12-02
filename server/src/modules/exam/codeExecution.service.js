import {
  CODING_EVALUATION_STATUS,
  CODING_LANGUAGES,
  CODING_VERDICTS,
} from "../../utils/constants.js";
import { BadRequestError } from "../../errors/customErrors.js";

export const SUPPORTED_CODING_LANGUAGES = new Set(Object.values(CODING_LANGUAGES));
export const MAX_SOURCE_CODE_BYTES = 65536; // 64 KB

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

async function invokeIsolatedRunner({ language, source_code, stdin, time_limit_ms, memory_limit_kb }) {
  // Zero secrets/env/hidden metadata ever passed into sandbox payload
  const sandboxPayload = {
    language,
    source_code,
    stdin: String(stdin || ""),
    time_limit_ms: Math.min(Math.max(Number(time_limit_ms) || 2000, 100), 15000),
    memory_limit_kb: Math.min(Math.max(Number(memory_limit_kb) || 262144, 16384), 1048576),
  };

  if (customSandboxRunner) {
    return customSandboxRunner(sandboxPayload);
  }

  const runnerUrl = process.env.CODE_EXECUTION_RUNNER_URL;
  if (!runnerUrl) {
    throw new BadRequestError(
      "Isolated code execution sandbox is not configured (CODE_EXECUTION_RUNNER_URL missing)",
    );
  }

  const headers = { "Content-Type": "application/json" };
  if (process.env.CODE_EXECUTION_API_KEY) {
    headers["x-api-key"] = process.env.CODE_EXECUTION_API_KEY;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), sandboxPayload.time_limit_ms + 5000);
  try {
    const response = await fetch(runnerUrl, {
      method: "POST",
      headers,
      body: JSON.stringify(sandboxPayload),
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new BadRequestError(`Sandbox execution failed with status ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timeoutId);
  }
}

function normalizeOutput(text = "") {
  return String(text || "").replace(/\r\n/g, "\n").trim();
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

  for (const tc of activeCases) {
    const weight = Number(tc.weight ?? 1);
    totalWeight += weight;

    const execRes = await invokeIsolatedRunner({
      language,
      source_code: sourceCode,
      stdin: tc.input || "",
      time_limit_ms: problem?.time_limit_ms || 2000,
      memory_limit_kb: problem?.memory_limit_kb || 262144,
    });

    maxRuntimeMs = Math.max(maxRuntimeMs, Number(execRes?.runtime_ms || 0));
    maxMemoryKb = Math.max(maxMemoryKb, Number(execRes?.memory_kb || 0));

    let caseVerdict = execRes?.verdict || null;
    if (!caseVerdict) {
      if (execRes?.compile_error) {
        caseVerdict = CODING_VERDICTS.COMPILATION_ERROR;
        compileOutput = String(execRes.compile_error).slice(0, 1000);
      } else if (execRes?.timed_out) {
        caseVerdict = CODING_VERDICTS.TIME_LIMIT_EXCEEDED;
      } else if (execRes?.memory_exceeded) {
        caseVerdict = CODING_VERDICTS.MEMORY_LIMIT_EXCEEDED;
      } else if (execRes?.runtime_error) {
        caseVerdict = CODING_VERDICTS.RUNTIME_ERROR;
      } else if (normalizeOutput(execRes?.stdout) === normalizeOutput(tc.expected_output)) {
        caseVerdict = CODING_VERDICTS.ACCEPTED;
      } else {
        caseVerdict = CODING_VERDICTS.WRONG_ANSWER;
      }
    }

    const passed = caseVerdict === CODING_VERDICTS.ACCEPTED;
    if (passed) {
      passedCount += 1;
      earnedWeight += weight;
    } else if (overallVerdict === CODING_VERDICTS.ACCEPTED) {
      overallVerdict = caseVerdict;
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
  const score =
    totalWeight > 0 ? Math.round(((earnedWeight / totalWeight) * maxScore) * 100) / 100 : 0;

  return {
    execution_status:
      overallVerdict === CODING_VERDICTS.COMPILATION_ERROR
        ? CODING_EVALUATION_STATUS.FAILED
        : CODING_EVALUATION_STATUS.EVALUATED,
    evaluation_status: CODING_EVALUATION_STATUS.EVALUATED,
    verdict: overallVerdict,
    score,
    max_score: maxScore,
    passed_test_cases: passedCount,
    total_test_cases: activeCases.length,
    compile_output: compileOutput,
    runtime_ms: maxRuntimeMs,
    memory_kb: maxMemoryKb,
    sample_results: includeSampleDetails ? sampleResults : undefined,
  };
}
