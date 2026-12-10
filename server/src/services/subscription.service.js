import crypto from "crypto";
import tbl_payment from "../modules/subscription/payment.model.js";
import { RecruitmentPlan, RecruitmentSubscription } from "../modules/subscription/subscription.model.js";

/**
 * Constant-time HMAC-SHA256 verification helper for Razorpay signatures & webhooks.
 */
export function verifyRazorpaySignature(payload, signature, secret) {
  if (!payload || !signature || !secret) return false;
  const expected = crypto.createHmac("sha256", secret).update(String(payload)).digest("hex");
  const sigBuf = Buffer.from(String(signature), "utf8");
  const expBuf = Buffer.from(expected, "utf8");
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

/**
 * Centralized student subscription lookup + expiry + active + plan feature check.
 */
export async function getActiveStudentSubscription(studentId, { requiredFeature = null } = {}) {
  const now = new Date();
  const payment = await tbl_payment
    .findOne({
      user_id: studentId,
      status: "Paid",
      expires_at: { $gt: now },
      is_active: { $ne: false },
    })
    .sort("-expires_at");

  if (!payment) {
    return { active: false, reason: "no_active_subscription", payment: null, plan: null };
  }

  let plan = null;
  if (requiredFeature) {
    plan = await RecruitmentPlan.findOne({
      plan_name: payment.plan_name,
      plan_for: "student",
    });
    if (plan && plan.features && plan.features[requiredFeature] === false) {
      return { active: false, reason: "feature_restricted", payment, plan };
    }
  }

  return { active: true, reason: null, payment, plan };
}

/**
 * Centralized company/recruiter subscription lookup.
 */
export async function getActiveCompanySubscription(companyId) {
  const now = new Date();
  return RecruitmentSubscription.findOne({
    company_id: companyId,
    status: "Paid",
    is_active: true,
    expires_at: { $gt: now },
  }).populate("plan_id");
}

/**
 * Handles Razorpay webhook events (payment.captured / payment.failed) idempotently.
 */
export async function processRazorpayWebhook(rawBody, signatureHeader) {
  const secret = process.env.RAZORPAY_WEBHOOK_SECRET || process.env.RAZORPAY_KEY_SECRET || "placeholder_secret";
  const payloadStr = Buffer.isBuffer(rawBody)
    ? rawBody.toString("utf8")
    : typeof rawBody === "string"
      ? rawBody
      : JSON.stringify(rawBody || {});
  if (!verifyRazorpaySignature(payloadStr, signatureHeader, secret)) {
    return { ok: false, status: 400, msg: "Invalid webhook signature" };
  }

  const event = typeof payloadStr === "string" && (Buffer.isBuffer(rawBody) || typeof rawBody === "string")
    ? JSON.parse(payloadStr)
    : rawBody;
  const eventType = event?.event;
  const entity = event?.payload?.payment?.entity;
  const orderId = entity?.order_id;
  const paymentId = entity?.id;

  if (!orderId) {
    return { ok: true, status: 200, msg: "Webhook ignored (no order_id)" };
  }

  if (eventType === "payment.captured") {
    const stuPay = await tbl_payment.findOne({ orderId });
    if (stuPay && stuPay.status !== "Paid") {
      const plan = await RecruitmentPlan.findOne({ plan_name: stuPay.plan_name, plan_for: "student" });
      const days = plan?.validity_days || 30;
      const now = new Date();
      stuPay.paymentId = paymentId;
      stuPay.status = "Paid";
      stuPay.is_active = true;
      stuPay.expires_at = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      await stuPay.save();
    }

    const compSub = await RecruitmentSubscription.findOne({ orderId });
    if (compSub && compSub.status !== "Paid") {
      const plan = await RecruitmentPlan.findById(compSub.plan_id);
      const days = plan?.validity_days || 30;
      const now = new Date();
      compSub.paymentId = paymentId;
      compSub.status = "Paid";
      compSub.is_active = true;
      compSub.starts_at = now;
      compSub.expires_at = new Date(now.getTime() + days * 24 * 60 * 60 * 1000);
      await compSub.save();
    }
  } else if (eventType === "payment.failed") {
    await tbl_payment.updateOne({ orderId, status: { $ne: "Paid" } }, { $set: { status: "Failed", is_active: false } });
    await RecruitmentSubscription.updateOne({ orderId, status: { $ne: "Paid" } }, { $set: { status: "Failed", is_active: false } });
  }

  return { ok: true, status: 200, msg: "Webhook processed" };
}
