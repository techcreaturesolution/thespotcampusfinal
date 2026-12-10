import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  logger,
  redactString,
  sanitizeValue,
  getConfiguredLogLevel,
  createLogEntry,
} from "../src/utils/logger.js";
import errorHandlerMiddleware from "../src/middleware/errorHandlerMiddleware.js";
import { requestContextMiddleware } from "../src/middleware/requestContextMiddleware.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");
const repoRoot = path.resolve(serverRoot, "..");

function createMockRes() {
  const headers = {};
  const res = {
    statusCode: 200,
    body: null,
    setHeader(k, v) {
      headers[k.toLowerCase()] = v;
    },
    getHeader(k) {
      return headers[k.toLowerCase()];
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
  return res;
}

test("Logging & Error Handling Security Suite", async (t) => {
  await t.test("1. Redacts Windows/POSIX paths, DB URIs, JWTs, OpenAI & Razorpay keys", () => {
    const raw =
      "Error at file:///D:/Ravi/Radhe/thespotcampusfinal/server/src/app.js:10:5 and C:\\Users\\Ravi\\secret.js and /home/deploy/app/index.js using mongodb+srv://admin:SuperPass123@cluster0.mongodb.net/db with Bearer eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJ1c2VySWQiOiIxMjMifQ.signature1234567890 sk-proj-abcdef1234567890abcdef rzp_live_1234567890abcdef";
    const redacted = redactString(raw);

    assert.equal(redacted.includes("D:/Ravi"), false);
    assert.equal(redacted.includes("C:\\Users"), false);
    assert.equal(redacted.includes("/home/deploy"), false);
    assert.equal(redacted.includes("SuperPass123"), false);
    assert.equal(redacted.includes("eyJhbGci"), false);
    assert.equal(redacted.includes("sk-proj-"), false);
    assert.equal(redacted.includes("rzp_live_"), false);
    assert.match(redacted, /\[LOCAL_PATH\]/);
    assert.match(redacted, /\[REDACTED_DB_URI\]/);
    assert.match(redacted, /\[REDACTED_AUTH_HEADER\]/);
    assert.match(redacted, /\[REDACTED_API_KEY\]/);
    assert.match(redacted, /\[REDACTED_RAZORPAY_KEY\]/);
  });

  await t.test("2. sanitizeValue redacts passwords, tokens, cookies, answer keys, and PII", () => {
    const dirty = {
      password: "MyPassword123!",
      authorization: "Bearer abcdefghijklmnop",
      cookie: "token=xyz123",
      razorpaySecret: "rzp_secret_value",
      answerKey: ["A", "B"],
      correctOption: 2,
      email: "student.user@college.edu",
      phone: "9876543210",
      nested: {
        token: "secret-jwt-token",
        safeField: "ok",
      },
    };

    const clean = sanitizeValue(dirty);
    assert.equal(clean.password, "[REDACTED]");
    assert.equal(clean.authorization, "[REDACTED]");
    assert.equal(clean.cookie, "[REDACTED]");
    assert.equal(clean.razorpaySecret, "[REDACTED]");
    assert.equal(clean.answerKey, "[REDACTED]");
    assert.equal(clean.correctOption, "[REDACTED]");
    assert.equal(clean.email, "s***@college.edu");
    assert.equal(clean.phone, "[REDACTED_PHONE]");
    assert.equal(clean.nested.token, "[REDACTED]");
    assert.equal(clean.nested.safeField, "ok");
  });

  await t.test("3. Production log level caps debug mode and emits structured fields", () => {
    const prevEnv = process.env.NODE_ENV;
    const prevLevel = process.env.LOG_LEVEL;
    try {
      process.env.NODE_ENV = "production";
      process.env.LOG_LEVEL = "debug";
      assert.equal(getConfiguredLogLevel(), "info");

      const entry = createLogEntry({
        severity: "error",
        module: "examController",
        requestId: "req-test-1234",
        errorCode: "TEST_ERR",
        message: "Failed at D:/Ravi/Radhe/thespotcampusfinal/server/src/app.js",
        context: { password: "secret", attemptId: "att-1" },
      });

      assert.ok(entry.timestamp);
      assert.equal(entry.severity, "error");
      assert.equal(entry.module, "examController");
      assert.equal(entry.requestId, "req-test-1234");
      assert.equal(entry.errorCode, "TEST_ERR");
      assert.equal(entry.message.includes("D:/Ravi"), false);
      assert.equal(entry.context.password, "[REDACTED]");
      assert.equal(entry.context.attemptId, "att-1");
    } finally {
      process.env.NODE_ENV = prevEnv;
      if (prevLevel === undefined) delete process.env.LOG_LEVEL;
      else process.env.LOG_LEVEL = prevLevel;
    }
  });

  await t.test("4. API errors hide local paths, stack traces, and secrets and never create server_errors.log", () => {
    const prevEnv = process.env.NODE_ENV;
    const origError = console.error;
    const origWarn = console.warn;
    const capturedLogs = [];
    console.error = (line) => capturedLogs.push(line);
    console.warn = (line) => capturedLogs.push(line);

    try {
      process.env.NODE_ENV = "production";
      const req = {
        method: "GET",
        originalUrl: "/api/exam/123",
        headers: {},
        ip: "127.0.0.1",
      };
      const res = createMockRes();
      requestContextMiddleware(req, res, () => {});

      const err = new Error(
        "Crash at D:/Ravi/Radhe/thespotcampusfinal/server/src/app.js with sk-proj-1234567890abcdef123456"
      );
      err.statusCode = 500;
      err.details = { mongoUri: "mongodb+srv://u:p@host/db" };

      errorHandlerMiddleware(err, req, res, () => {});

      assert.equal(res.statusCode, 500);
      assert.equal(res.body.msg, "Something went wrong, try again later");
      assert.equal(res.body.requestId, req.requestId);
      assert.equal(res.body.stack, undefined);
      assert.equal(res.body.details, undefined);
      assert.equal(JSON.stringify(res.body).includes("D:/Ravi"), false);
      assert.equal(JSON.stringify(res.body).includes("sk-proj-"), false);
      assert.equal(fs.existsSync(path.join(serverRoot, "server_errors.log")), false);
      assert.equal(fs.existsSync(path.join(repoRoot, "server_errors.log")), false);
      assert.ok(capturedLogs.length >= 1);
      assert.equal(capturedLogs[0].includes("D:/Ravi"), false);
      assert.equal(capturedLogs[0].includes("sk-proj-"), false);
    } finally {
      process.env.NODE_ENV = prevEnv;
      console.error = origError;
      console.warn = origWarn;
    }
  });

  await t.test("5. Authorization failures (401/403) log safely without leaking tokens", () => {
    const prevLevel = process.env.LOG_LEVEL;
    const origWarn = console.warn;
    const captured = [];
    console.warn = (line) => captured.push(line);

    try {
      process.env.LOG_LEVEL = "warn";
      const req = {
        method: "PATCH",
        originalUrl: "/api/application/999",
        headers: { authorization: "Bearer super_secret_jwt_token_value" },
        user: { userId: "usr-1", canonicalRole: "Student" },
        ip: "10.0.0.5",
      };
      const res = createMockRes();
      requestContextMiddleware(req, res, () => {});

      const err = new Error("Unauthorized to access this route");
      err.statusCode = 403;
      errorHandlerMiddleware(err, req, res, () => {});

      assert.equal(res.statusCode, 403);
      assert.equal(res.body.code, "AUTH_UNAUTHORIZED");
      assert.equal(res.body.requestId, req.requestId);
      assert.ok(captured.length >= 1);
      const parsed = JSON.parse(captured[0]);
      assert.equal(parsed.severity, "warn");
      assert.equal(parsed.module, "authorization");
      assert.equal(parsed.errorCode, "AUTH_UNAUTHORIZED");
      assert.equal(captured[0].includes("super_secret_jwt_token_value"), false);
    } finally {
      if (prevLevel === undefined) delete process.env.LOG_LEVEL;
      else process.env.LOG_LEVEL = prevLevel;
      console.warn = origWarn;
    }
  });

  await t.test("6. Repository and ignore rules exclude server_errors.log and local logs", () => {
    assert.equal(fs.existsSync(path.join(serverRoot, "server_errors.log")), false);
    assert.equal(fs.existsSync(path.join(repoRoot, "server_errors.log")), false);

    const gitignore = fs.readFileSync(path.join(repoRoot, ".gitignore"), "utf8");
    assert.match(gitignore, /server_errors\.log/);
    assert.match(gitignore, /\*\.log/);
    assert.match(gitignore, /logs\//);

    const dockerignore = fs.readFileSync(path.join(repoRoot, ".dockerignore"), "utf8");
    assert.match(dockerignore, /server_errors\.log/);
    assert.match(dockerignore, /\*\.log/);
    assert.match(dockerignore, /\.env/);
  });
});
