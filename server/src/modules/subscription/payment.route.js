import { Router } from "express";
const router = Router();

import { authorizePermissions } from "../../middleware/authMiddleware.js";
import { processRazorpayWebhook } from "../../services/subscription.service.js";
import {
  createOrder,
  verifyPayment,
  getAllPayments,
  getUserPayments,
  checkStudentSubscription,
} from "./payment.controller.js";

router.route("/").post(createOrder).get(authorizePermissions("Admin"), getAllPayments);
router.route("/verify").post(verifyPayment);
router.route("/check").get(checkStudentSubscription);
router.route("/my-payments").get(getUserPayments);
router.route("/webhook").post(async (req, res) => {
  const result = await processRazorpayWebhook(req.body, req.headers["x-razorpay-signature"]);
  res.status(result.status).json({ msg: result.msg });
});

export default router;
