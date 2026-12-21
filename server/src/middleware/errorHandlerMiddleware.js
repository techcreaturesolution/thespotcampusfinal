import { StatusCodes } from "http-status-codes";
import crypto from "crypto";
import { logger, redactString, sanitizeValue } from "../utils/logger.js";
import { isSrsEnvelopeRequest } from "../utils/apiResponse.js";

const GENERIC_SERVER_ERROR_MSG = "Something went wrong, try again later";

function resolveSafeErrorCode(err, statusCode) {
  if (err?.code && typeof err.code === "string") {
    return err.code;
  }
  if (statusCode === StatusCodes.UNAUTHORIZED) return "AUTH_UNAUTHENTICATED";
  if (statusCode === StatusCodes.FORBIDDEN) return "AUTH_UNAUTHORIZED";
  if (statusCode === StatusCodes.NOT_FOUND) return "RESOURCE_NOT_FOUND";
  if (statusCode === StatusCodes.TOO_MANY_REQUESTS) return "RATE_LIMITED";
  if (statusCode >= 400 && statusCode < 500) return "BAD_REQUEST";
  return "INTERNAL_SERVER_ERROR";
}

const errorHandlerMiddleware = (err, req, res, _next) => {
  const isProd = process.env.NODE_ENV === "production";
  const requestId = req?.requestId || req?.headers?.["x-request-id"] || `req-${crypto.randomUUID()}`;

  let statusCode = err?.statusCode || StatusCodes.INTERNAL_SERVER_ERROR;
  let msg = err?.message || GENERIC_SERVER_ERROR_MSG;

  // Mongoose validation error
  if (err?.name === "ValidationError") {
    statusCode = StatusCodes.BAD_REQUEST;
    msg = Object.values(err.errors || {})
      .map((item) => item.message)
      .join(", ");
  }

  // Mongoose cast error (invalid ID)
  if (err?.name === "CastError") {
    statusCode = StatusCodes.BAD_REQUEST;
    msg = `Invalid ID value: ${err.value}`;
  }

  // Multer file upload errors
  if (err?.name === "MulterError") {
    statusCode = StatusCodes.BAD_REQUEST;
    msg = err.message;
  }

  const errorCode = resolveSafeErrorCode(err, statusCode);
  const sanitizedStack = redactString(err?.stack || "");
  const sanitizedMessage = redactString(String(msg || GENERIC_SERVER_ERROR_MSG));

  const logContext = {
    statusCode,
    method: req?.method || null,
    route: redactString(req?.originalUrl || req?.url || ""),
    actorId: req?.user?.userId ? String(req.user.userId) : null,
    role: req?.user?.canonicalRole || req?.user?.role || null,
    ip: req?.ip || null,
    stack: sanitizedStack,
  };

  if (statusCode >= 500) {
    logger.error({
      module: "errorHandler",
      requestId,
      errorCode,
      message: sanitizedMessage,
      context: logContext,
    });
  } else {
    logger.warn({
      module: statusCode === 401 || statusCode === 403 ? "authorization" : "errorHandler",
      requestId,
      errorCode,
      message: sanitizedMessage,
      context: logContext,
    });
  }

  const clientMessage =
    isProd && statusCode >= 500 ? GENERIC_SERVER_ERROR_MSG : sanitizedMessage;

  const clientDetails =
    !isProd || statusCode < 500
      ? err?.details
        ? sanitizeValue(err.details)
        : undefined
      : undefined;

  if (isSrsEnvelopeRequest(req)) {
    const errorsList = Array.isArray(clientDetails)
      ? clientDetails
      : clientDetails
        ? [clientDetails]
        : [];
    return res.status(statusCode).json({
      success: false,
      message: clientMessage,
      error_code: errorCode,
      errors: errorsList,
      requestId,
    });
  }

  res.status(statusCode).json({
    msg: clientMessage,
    requestId,
    ...(errorCode ? { code: errorCode } : {}),
    ...(clientDetails !== undefined ? { details: clientDetails } : {}),
  });
};

export default errorHandlerMiddleware;
