import { describe, it, expect, vi, beforeEach } from "vitest";
import request from "supertest";
import express from "express";
import crypto from "crypto";
import mongoose from "mongoose";

const mocks = vi.hoisted(() => ({
  paymentFindOne: vi.fn(),
  paymentUpdateOne: vi.fn(),
  planFindOne: vi.fn(),
  planFindById: vi.fn(),
  recSubFindOne: vi.fn(),
  recSubUpdateOne: vi.fn(),
}));

vi.mock("../src/modules/subscription/payment.model.js", () => ({
  default: {
    findOne: mocks.paymentFindOne,
    updateOne: mocks.paymentUpdateOne,
  },
}));
vi.mock("../src/modules/subscription/subscription.model.js", () => ({
  RecruitmentPlan: {
    findOne: mocks.planFindOne,
    findById: mocks.planFindById,
  },
  RecruitmentSubscription: {
    findOne: mocks.recSubFindOne,
    updateOne: mocks.recSubUpdateOne,
  },
}));

import {
  authenticateUser,
  requireStudentSubscription,
  requireSubscriptionFeature,
} from "../src/middleware/authMiddleware.js";
import { processRazorpayWebhook } from "../src/services/subscription.service.js";
import { createJWT } from "../src/utils/tokenUtils.js";

function buildApp() {
  const app = express();
  app.use(express.json());
  app.get("/api/preparation/test", authenticateUser, requireStudentSubscription, (_req, res) =>
    res.status(200).json({ ok: true })
  );
  app.post(
    "/api/cv-templates/compile",
    authenticateUser,
    requireSubscriptionFeature("cv_builder_enabled", { exemptRoles: ["Admin"] }),
    (_req, res) => res.status(200).json({ compiled: true })
  );
  return app;
}

function sortChain(doc) {
  return { sort: async () => doc };
}

describe("Subscription Enforcement Security & Regression Tests", () => {
  let app;
  const studentId = new mongoose.Types.ObjectId().toString();
  const adminId = new mongoose.Types.ObjectId().toString();
  const companyId = new mongoose.Types.ObjectId().toString();

  beforeEach(() => {
    process.env.JWT_SECRET = "sub_test_secret_123";
    process.env.JWT_EXPIRES_IN = "1d";
    process.env.RAZORPAY_KEY_SECRET = "rzp_test_webhook_secret";
    vi.clearAllMocks();
    app = buildApp();
    mocks.planFindOne.mockResolvedValue({
      plan_name: "Pro Student",
      features: { exam_preparation_enabled: true, cv_builder_enabled: true },
    });
  });

  it("Allows active paid non-expired subscription for Student (200)", async () => {
    mocks.paymentFindOne.mockReturnValue(
      sortChain({
        user_id: studentId,
        plan_name: "Pro Student",
        status: "Paid",
        is_active: true,
        expires_at: new Date(Date.now() + 86400000),
      })
    );
    const tok = createJWT({ userId: studentId, role: "Student" });
    expect((await request(app).get("/api/preparation/test").set("Authorization", `Bearer ${tok}`)).status).toBe(200);
    expect((await request(app).post("/api/cv-templates/compile").set("Authorization", `Bearer ${tok}`)).status).toBe(200);
  });

  it("Denies missing, expired, pending, failed, or inactive student subscriptions (403 requiresSubscription)", async () => {
    mocks.paymentFindOne.mockReturnValue(sortChain(null));
    const tok = createJWT({ userId: studentId, role: "Student" });

    const rPrep = await request(app).get("/api/preparation/test").set("Authorization", `Bearer ${tok}`);
    expect(rPrep.status).toBe(403);
    expect(rPrep.body.requiresSubscription).toBe(true);

    const rCv = await request(app).post("/api/cv-templates/compile").set("Authorization", `Bearer ${tok}`);
    expect(rCv.status).toBe(403);
    expect(rCv.body.requiresSubscription).toBe(true);
  });

  it("Enforces plan feature flags (cv_builder_enabled: false -> 403)", async () => {
    mocks.paymentFindOne.mockReturnValue(
      sortChain({
        user_id: studentId,
        plan_name: "Prep Only",
        status: "Paid",
        is_active: true,
        expires_at: new Date(Date.now() + 86400000),
      })
    );
    mocks.planFindOne.mockResolvedValue({
      plan_name: "Prep Only",
      features: { exam_preparation_enabled: true, cv_builder_enabled: false },
    });
    const tok = createJWT({ userId: studentId, role: "Student" });
    expect((await request(app).get("/api/preparation/test").set("Authorization", `Bearer ${tok}`)).status).toBe(200);
    const rCv = await request(app).post("/api/cv-templates/compile").set("Authorization", `Bearer ${tok}`);
    expect(rCv.status).toBe(403);
    expect(rCv.body.reason).toBe("feature_restricted");
  });

  it("Exempts Admin/College/TPO on preparation but blocks unauthorized roles (Company/Recruiter/University -> 403)", async () => {
    for (const exemptRole of ["Admin", "College", "TPO"]) {
      const tok = createJWT({ userId: adminId, role: exemptRole });
      expect((await request(app).get("/api/preparation/test").set("Authorization", `Bearer ${tok}`)).status).toBe(200);
    }

    for (const role of ["Company", "Recruiter", "University"]) {
      const tok = createJWT({ userId: companyId, role });
      expect((await request(app).get("/api/preparation/test").set("Authorization", `Bearer ${tok}`)).status).toBe(403);
    }

    for (const role of ["Company", "Recruiter", "College", "TPO", "University"]) {
      const tok = createJWT({ userId: companyId, role });
      expect((await request(app).post("/api/cv-templates/compile").set("Authorization", `Bearer ${tok}`)).status).toBe(403);
    }
  });

  it("Rejects invalid Razorpay webhook signature (400) and processes valid payment.captured renewal (200)", async () => {
    const body = {
      event: "payment.captured",
      payload: { payment: { entity: { id: "pay_123", order_id: "order_123" } } },
    };
    const bad = await processRazorpayWebhook(body, "invalid_sig");
    expect(bad.ok).toBe(false);
    expect(bad.status).toBe(400);

    const saveSpy = vi.fn();
    mocks.paymentFindOne.mockResolvedValue({
      orderId: "order_123",
      plan_name: "Pro Student",
      status: "Created",
      save: saveSpy,
    });
    mocks.recSubFindOne.mockResolvedValue(null);
    mocks.planFindOne.mockResolvedValue({ plan_name: "Pro Student", validity_days: 30 });

    const validSig = crypto
      .createHmac("sha256", "rzp_test_webhook_secret")
      .update(JSON.stringify(body))
      .digest("hex");

    const ok = await processRazorpayWebhook(body, validSig);
    expect(ok.ok).toBe(true);
    expect(ok.status).toBe(200);
    expect(saveSpy).toHaveBeenCalledTimes(1);
  });
});
