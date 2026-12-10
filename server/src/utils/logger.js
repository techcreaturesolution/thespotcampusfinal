import fs from "fs";
import path from "path";
import crypto from "crypto";

const LOG_LEVELS = {
  error: 0,
  warn: 1,
  info: 2,
  debug: 3,
};

const SENSITIVE_KEY_PATTERN =
  /^(?:password|newpassword|oldpassword|confirmpassword|pass|pwd|token|accesstoken|refreshtoken|idtoken|jwt|authtoken|resettoken|cookie|cookies|set-cookie|session|sessionid|connect\.sid|authorization|x-api-key|apikey|api_key|secret|clientsecret|razorpaysecret|razorpay_secret|key_secret|openaiapikey|openai_api_key|jwt_secret|mongo_uri|database_url|answerkey|correctoption|correct_answer|correctanswers|iscorrect|aadhaar|pan|ssn|bankaccount|ifsc)$/i;

const PII_EMAIL_KEY_PATTERN = /^(?:email|studentemail|useremail|contactemail)$/i;
const PII_PHONE_KEY_PATTERN = /^(?:phone|mobile|phoneno|phonenumber|contactnumber)$/i;

/**
 * Resolve effective log level from environment variables.
 * Debug logging is automatically capped in production.
 */
export function getConfiguredLogLevel() {
  const isProd = process.env.NODE_ENV === "production";
  const raw = String(process.env.LOG_LEVEL || "").trim().toLowerCase();
  if (raw && Object.prototype.hasOwnProperty.call(LOG_LEVELS, raw)) {
    if (isProd && raw === "debug") {
      return "info";
    }
    return raw;
  }
  if (isProd) return "info";
  if (process.env.NODE_ENV === "test") return "warn";
  return "debug";
}

function maskEmail(value) {
  const str = String(value || "");
  const atIdx = str.indexOf("@");
  if (atIdx <= 1) return "[REDACTED_EMAIL]";
  return `${str[0]}***@${str.slice(atIdx + 1)}`;
}

/**
 * Redact local filesystem paths, DB URIs, JWTs, API keys, and auth headers from any string.
 */
export function redactString(input) {
  if (typeof input !== "string") return input;
  let out = input;

  // Redact current working directory explicitly (both slash variants)
  const cwd = process.cwd();
  if (cwd) {
    const escapedBack = cwd.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const escapedFwd = cwd.replace(/\\/g, "/").replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    out = out.replace(new RegExp(`file:///${escapedFwd}[^\\s)"']*`, "gi"), "[LOCAL_PATH]");
    out = out.replace(new RegExp(escapedBack, "gi"), "[LOCAL_PATH]");
    out = out.replace(new RegExp(escapedFwd, "gi"), "[LOCAL_PATH]");
  }

  // Database connection strings (redact before path patterns so scheme:// isn't misread as drive:/)
  out = out.replace(/(?:mongodb(?:\+srv)?|postgres(?:ql)?|mysql|redis|amqp):\/\/[^\s"'`]+/gi, "[REDACTED_DB_URI]");

  // Windows file:// URLs and drive paths (both \ and /, excluding URL schemes like http://)
  out = out.replace(/file:\/\/\/[A-Za-z]:[\\/][^\s)"']+/g, "[LOCAL_PATH]");
  out = out.replace(/(?<![A-Za-z0-9+.-])[A-Za-z]:(?:\\|\/(?!\/))[^\s)"':,]+(?:\.[A-Za-z0-9]+)?(?::\d+:\d+)?/g, "[LOCAL_PATH]");

  // POSIX absolute paths commonly seen in containers/servers
  out = out.replace(/(?:^|[\s(])(\/(?:home|Users|var|app|srv|opt|tmp|etc|usr|root)\/[^\s)"']+)/g, (m, p1) =>
    m.replace(p1, "[LOCAL_PATH]")
  );

  // Bearer / Basic auth headers
  out = out.replace(/(?:Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/gi, "[REDACTED_AUTH_HEADER]");

  // JWT tokens (header.payload.signature)
  out = out.replace(/\beyJ[A-Za-z0-9_-]{8,}\.eyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g, "[REDACTED_JWT]");

  // Known provider API keys (OpenAI, Razorpay, AWS, Stripe, etc.)
  out = out.replace(/\bsk-(?:proj-)?[A-Za-z0-9_-]{16,}\b/g, "[REDACTED_API_KEY]");
  out = out.replace(/\brzp_(?:live|test)_[A-Za-z0-9_]{8,}\b/gi, "[REDACTED_RAZORPAY_KEY]");
  out = out.replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED_AWS_KEY]");

  // Inline key=value secret query/body parameters
  out = out.replace(
    /([?&]?(?:api_?key|token|access_?token|refresh_?token|password|secret|key_secret)=)([^&\s"']+)/gi,
    "$1[REDACTED]"
  );

  return out;
}

/**
 * Recursively sanitize objects/arrays for safe structured logging.
 */
export function sanitizeValue(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === "string") return redactString(value);
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (value instanceof Date) return value.toISOString();
  if (value instanceof Error) {
    return {
      name: value.name,
      message: redactString(value.message || ""),
      ...(value.code ? { code: value.code } : {}),
    };
  }
  if (typeof value !== "object") return String(value);

  if (seen.has(value)) return "[CIRCULAR]";
  if (depth >= 5) return "[MAX_DEPTH]";
  seen.add(value);

  if (Array.isArray(value)) {
    return value.slice(0, 50).map((item) => sanitizeValue(item, depth + 1, seen));
  }

  const sanitized = {};
  for (const [key, val] of Object.entries(value)) {
    if (SENSITIVE_KEY_PATTERN.test(key)) {
      sanitized[key] = "[REDACTED]";
    } else if (PII_EMAIL_KEY_PATTERN.test(key) && typeof val === "string") {
      sanitized[key] = maskEmail(val);
    } else if (PII_PHONE_KEY_PATTERN.test(key) && val !== undefined && val !== null) {
      sanitized[key] = "[REDACTED_PHONE]";
    } else {
      sanitized[key] = sanitizeValue(val, depth + 1, seen);
    }
  }
  return sanitized;
}

function rotateLogFileIfNeeded(logFilePath, maxBytes, maxFiles) {
  try {
    if (!fs.existsSync(logFilePath)) return;
    const stats = fs.statSync(logFilePath);
    if (stats.size < maxBytes) return;

    for (let i = maxFiles - 1; i >= 1; i--) {
      const src = `${logFilePath}.${i}`;
      const dst = `${logFilePath}.${i + 1}`;
      if (fs.existsSync(src)) {
        if (i + 1 > maxFiles) {
          fs.unlinkSync(src);
        } else {
          fs.renameSync(src, dst);
        }
      }
    }
    fs.renameSync(logFilePath, `${logFilePath}.1`);
  } catch {
    // Non-blocking rotation failure
  }
}

function writeOptionalFileLog(serializedLine) {
  if (process.env.ENABLE_FILE_LOGGING !== "true") return;
  try {
    const logDir = process.env.LOG_DIR
      ? path.resolve(process.env.LOG_DIR)
      : path.resolve(process.cwd(), "logs");
    if (!fs.existsSync(logDir)) {
      fs.mkdirSync(logDir, { recursive: true, mode: 0o750 });
    }
    const logFilePath = path.join(logDir, "app.log");
    const maxBytes = Number(process.env.LOG_MAX_BYTES) || 5 * 1024 * 1024;
    const maxFiles = Number(process.env.LOG_MAX_FILES) || 5;
    rotateLogFileIfNeeded(logFilePath, maxBytes, maxFiles);
    fs.appendFileSync(logFilePath, `${serializedLine}\n`, { mode: 0o640 });
  } catch {
    // Never crash request handling due to file logging
  }
}

export function createLogEntry({
  severity = "info",
  module = "app",
  requestId = null,
  errorCode = null,
  message = "",
  context = null,
}) {
  return {
    timestamp: new Date().toISOString(),
    severity,
    service: process.env.SERVICE_NAME || "thespotcampus-api",
    module,
    requestId: requestId || `log-${crypto.randomUUID()}`,
    ...(errorCode ? { errorCode } : {}),
    message: redactString(String(message || "")),
    ...(context && typeof context === "object" ? { context: sanitizeValue(context) } : {}),
  };
}

function emit(severity, payload) {
  const configured = getConfiguredLogLevel();
  if (LOG_LEVELS[severity] > LOG_LEVELS[configured]) {
    return null;
  }

  const entry = createLogEntry({ severity, ...payload });
  const line = JSON.stringify(entry);

  if (severity === "error") {
    console.error(line);
  } else if (severity === "warn") {
    console.warn(line);
  } else {
    console.log(line);
  }

  writeOptionalFileLog(line);
  return entry;
}

export const logger = {
  error: (payload) => emit("error", payload),
  warn: (payload) => emit("warn", payload),
  info: (payload) => emit("info", payload),
  debug: (payload) => emit("debug", payload),
};

export default logger;
