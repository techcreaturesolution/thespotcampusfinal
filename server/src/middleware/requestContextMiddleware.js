import crypto from "crypto";

const SAFE_REQUEST_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

/**
 * Attach a correlation requestId to every incoming request and expose X-Request-Id header.
 */
export function requestContextMiddleware(req, res, next) {
  const incoming = req.headers?.["x-request-id"];
  const requestId =
    typeof incoming === "string" && SAFE_REQUEST_ID_RE.test(incoming.trim())
      ? incoming.trim()
      : `req-${crypto.randomUUID()}`;

  req.requestId = requestId;
  res.setHeader("X-Request-Id", requestId);
  next();
}

export default requestContextMiddleware;
