import { Router } from "express";
const router = Router();

import {
  createPlan,
  getAllPlans,
  getActivePlans,
  updatePlan,
  deletePlan,
  createSubscriptionOrder,
  verifySubscriptionPayment,
  checkSubscription,
  getCompanySubscriptions,
  getAllSubscriptions,
} from "./subscription.controller.js";
import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { processRazorpayWebhook } from "../../services/subscription.service.js";

// Public: Active plans
router.route("/plans/active").get(getActivePlans);

// Admin: Plan management
router
  .route("/plans")
  .get(authorizePermissions("Admin"), getAllPlans)
  .post(authorizePermissions("Admin"), createPlan);
router
  .route("/plans/:id")
  .patch(authorizePermissions("Admin"), updatePlan)
  .delete(authorizePermissions("Admin"), deletePlan);

// Admin: All subscriptions
router.route("/all").get(authorizePermissions("Admin"), getAllSubscriptions);

// Company & Recruiter: Purchase and manage subscription
router.route("/order").post(authorizePermissions("Company", "Recruiter"), createSubscriptionOrder);
router.route("/verify").post(authorizePermissions("Company", "Recruiter"), verifySubscriptionPayment);
router.route("/check").get(authorizePermissions("Admin", "Company", "Recruiter"), checkSubscription);
router.route("/check/:id").get(authorizePermissions("Admin", "Company", "Recruiter"), checkSubscription);
router.route("/my").get(authorizePermissions("Company", "Recruiter"), getCompanySubscriptions);
router.route("/webhook").post(async (req, res) => {
  const result = await processRazorpayWebhook(req.body, req.headers["x-razorpay-signature"]);
  res.status(result.status).json({ msg: result.msg });
});

export default router;
