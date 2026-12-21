import { Router } from "express";
import {
  cancelCareerCalendarEventHandler,
  createCareerCalendarEventHandler,
  listCareerCalendarHandler,
  rescheduleCareerCalendarEventHandler,
} from "./careerCalendar.controller.js";
import { validateIdParam } from "../../middleware/validationMiddleware.js";

const router = Router();

router
  .route("/")
  .get(listCareerCalendarHandler)
  .post(createCareerCalendarEventHandler);

router
  .route("/:id/reschedule")
  .patch(validateIdParam, rescheduleCareerCalendarEventHandler);

router
  .route("/:id/cancel")
  .patch(validateIdParam, cancelCareerCalendarEventHandler);

export default router;
