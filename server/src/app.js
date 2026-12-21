import "express-async-errors";
import express from "express";
import http from "http";
import { Server } from "socket.io";
import morgan from "morgan";
import cookieParser from "cookie-parser";
import cloudinary from "cloudinary";
import cors from "cors";
import helmet from "helmet";
import { dirname } from "path";
import { fileURLToPath } from "url";
import path from "path";

// Config modules
import { setupSocketIO } from "./config/socket.js";
import { generalLimiter, authLimiter, paymentLimiter } from "./config/rateLimiter.js";
import { setupUploads } from "./config/uploads.js";

// Middleware
import errorHandlerMiddleware from "./middleware/errorHandlerMiddleware.js";
import requestContextMiddleware from "./middleware/requestContextMiddleware.js";
import logger from "./utils/logger.js";
import mongoSanitize from "express-mongo-sanitize";
import { sanitizeInput } from "./middleware/validationMiddleware.js";
import { cleanupUploadOnError } from "./middleware/fileUploadMiddleware.js";
import { requireIdempotency } from "./modules/idempotency/idempotencyMiddleware.js";

import { createApiRouter } from "./config/routes.js";
import { isSrsEnvelopeRequest, srsEnvelopeMiddleware } from "./utils/apiResponse.js";
import { processRazorpayWebhook } from "./services/subscription.service.js";

const allowedOrigins = [
  "https://thespotcampus.netlify.app",
  ...(process.env.CLIENT_URL
    ? process.env.CLIENT_URL.split(",").map(url => url.trim())
    : ["http://localhost:5173", "http://localhost:4173", "http://localhost:5174"])
];

const app = express();
app.set("trust proxy", 1);

// Middleware to clean client IP address (removing port number if forwarded by reverse proxy like IIS ARR)
app.use((req, res, next) => {
  const rawIp = req.ip;
  if (rawIp) {
    let cleanIp = rawIp;
    if (cleanIp.includes('.')) {
      cleanIp = cleanIp.split(':')[0];
    } else if (cleanIp.startsWith('[') && cleanIp.includes(']')) {
      cleanIp = cleanIp.substring(1, cleanIp.indexOf(']'));
    }
    Object.defineProperty(req, 'ip', {
      value: cleanIp,
      configurable: true,
      enumerable: true,
      writable: true
    });
  }
  next();
});

const server = http.createServer(app);

// Socket.IO for real-time proctoring
const io = new Server(server, {
  cors: {
    origin: allowedOrigins,
    credentials: true,
  },
});

// Setup Socket.IO Event Handlers
setupSocketIO(io);
app.set("io", io);

// Cloudinary config
cloudinary.config({
  cloud_name: process.env.CLOUD_NAME || process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUD_API_KEY || process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUD_API_SECRET || process.env.CLOUDINARY_API_SECRET,
});

const __dirname = dirname(fileURLToPath(import.meta.url));
const serverRoot = path.resolve(__dirname, "..");

// Security & correlation middleware
app.use(requestContextMiddleware);
app.use(helmet({ contentSecurityPolicy: false }));
app.use(mongoSanitize());
app.use(
  cors({
    origin: allowedOrigins,
    credentials: true,
  })
);

if (process.env.NODE_ENV === "development") {
  app.use(morgan("dev"));
}



// Serve uploaded files securely
setupUploads(app, serverRoot);

app.use(cookieParser());

// Razorpay webhooks must be mounted before express.json() and outside authenticateUser
// so signature verification receives the exact raw request body.
const handleRazorpayWebhook = async (req, res) => {
  try {
    const rawPayload = Buffer.isBuffer(req.body) ? req.body.toString("utf8") : req.body;
    const result = await processRazorpayWebhook(rawPayload, req.headers["x-razorpay-signature"]);
    return res.status(result.status).json({ msg: result.msg });
  } catch {
    return res.status(400).json({ msg: "Invalid webhook payload" });
  }
};
app.post("/api/payment/webhook", express.raw({ type: "application/json", limit: "2mb" }), handleRazorpayWebhook);
app.post("/api/recruitment-subscription/webhook", express.raw({ type: "application/json", limit: "2mb" }), handleRazorpayWebhook);

app.use(express.json({ limit: "10mb" }));
app.use(express.urlencoded({ extended: true, limit: "10mb" }));

// Input sanitization middleware
app.use(sanitizeInput);

// Apply rate limiting & idempotency
app.use("/api/", generalLimiter); // General rate limiting for all API routes
app.use("/api/", requireIdempotency); // Enforce request idempotency (anti-duplicate guard)
app.use("/api/auth", authLimiter); // Strict limiting for auth routes
app.use("/api/login", authLimiter); // Strict limiting for login routes
app.use("/api/order", paymentLimiter); // Strict limiting for payment routes
app.use("/api/payment", paymentLimiter); // Strict limiting for payment routes
app.use("/api/v1/campus/auth", authLimiter);
app.use("/api/v1/campus/login", authLimiter);
app.use("/api/v1/campus/order", paymentLimiter);
app.use("/api/v1/campus/payment", paymentLimiter);

// Health check
app.get("/api/test", (req, res) => {
  res.json({ message: "The Spot Campus Final API v2.0 - Running" });
});

// Certificate Transparency report endpoint
app.post("/api/ct-report", (req, res) => {
  logger.info({
    module: "securityReports",
    requestId: req.requestId,
    message: "CT Report received",
    context: { body: req.body },
  });
  res.status(200).json({ received: true, requestId: req.requestId });
});

// Content Security Policy violation report endpoint
app.post("/api/csp-report", (req, res) => {
  logger.warn({
    module: "securityReports",
    requestId: req.requestId,
    errorCode: "CSP_VIOLATION",
    message: "CSP Violation received",
    context: { body: req.body },
  });
  res.status(200).json({ received: true, requestId: req.requestId });
});

// Mount canonical API router under both /api/v1/campus (SRS v1.0) and /api (legacy)
const apiRouter = createApiRouter();
app.use("/api/v1/campus", srsEnvelopeMiddleware, apiRouter);
app.use("/api", apiRouter);

app.use("*", (req, res) => {
  if (isSrsEnvelopeRequest(req)) {
    return res.status(404).json({
      success: false,
      message: "Route not found",
      error_code: "ROUTE_NOT_FOUND",
      errors: [],
    });
  }
  res.status(404).json({ msg: "not found" });
});

// File upload error cleanup middleware
app.use(cleanupUploadOnError);

app.use(errorHandlerMiddleware);

export { app, server, io };
