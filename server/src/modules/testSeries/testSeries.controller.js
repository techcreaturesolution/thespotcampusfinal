import { StatusCodes } from "http-status-codes";
import {
  addTestToSeries,
  bulkEnrollStudentsInSeries,
  createTestSeries,
  deleteDraftTestSeries,
  duplicateTestSeries,
  enrollStudentInSeries,
  getSeriesAnalytics,
  getStudentTestSeriesDashboard,
  getStudentTestSeriesDetail,
  getTestSeriesDetail,
  listSeriesEnrollments,
  listTestSeries,
  removeTestFromSeries,
  reorderSeriesTests,
  startSeriesTest,
  transitionTestSeriesStatus,
  updateTestSeries,
} from "./testSeries.service.js";
import { TEST_SERIES_STATUS } from "./testSeries.model.js";

function actorFromReq(req) {
  return {
    userId: req.user?.userId || req.user?.id || null,
    role: req.user?.role || null,
    instituteId: req.user?.instituteId || req.user?.institute_id || null,
    collegeId: req.user?.collegeId || req.user?.college_id || null,
  };
}

function handleError(res, err) {
  return res.status(err.statusCode || StatusCodes.INTERNAL_SERVER_ERROR).json({
    success: false,
    msg: err.message || "Unexpected test series error",
    code: err.code || null,
  });
}

// Admin / TPO / College handlers
export async function createTestSeriesHandler(req, res) {
  try {
    const series = await createTestSeries(req.body || {}, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function updateTestSeriesHandler(req, res) {
  try {
    const series = await updateTestSeries(req.params.seriesId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listTestSeriesHandler(req, res) {
  try {
    const data = await listTestSeries(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getTestSeriesDetailHandler(req, res) {
  try {
    const series = await getTestSeriesDetail(req.params.seriesId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function deleteDraftTestSeriesHandler(req, res) {
  try {
    const result = await deleteDraftTestSeries(req.params.seriesId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...result });
  } catch (err) {
    handleError(res, err);
  }
}

export async function publishTestSeriesHandler(req, res) {
  try {
    const series = await transitionTestSeriesStatus(
      req.params.seriesId,
      TEST_SERIES_STATUS.PUBLISHED,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function unpublishTestSeriesHandler(req, res) {
  try {
    const series = await transitionTestSeriesStatus(
      req.params.seriesId,
      TEST_SERIES_STATUS.DRAFT,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function archiveTestSeriesHandler(req, res) {
  try {
    const series = await transitionTestSeriesStatus(
      req.params.seriesId,
      TEST_SERIES_STATUS.ARCHIVED,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function duplicateTestSeriesHandler(req, res) {
  try {
    const series = await duplicateTestSeries(req.params.seriesId, actorFromReq(req));
    res.status(StatusCodes.CREATED).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function addTestToSeriesHandler(req, res) {
  try {
    const series = await addTestToSeries(req.params.seriesId, req.body || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function removeTestFromSeriesHandler(req, res) {
  try {
    const series = await removeTestFromSeries(
      req.params.seriesId,
      req.params.testItemId,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function reorderSeriesTestsHandler(req, res) {
  try {
    const series = await reorderSeriesTests(
      req.params.seriesId,
      req.body?.orderedIds || [],
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, series });
  } catch (err) {
    handleError(res, err);
  }
}

export async function enrollStudentHandler(req, res) {
  try {
    const enrollment = await enrollStudentInSeries(
      req.params.seriesId,
      req.body?.student_id || null,
      actorFromReq(req),
    );
    res.status(StatusCodes.CREATED).json({ success: true, enrollment });
  } catch (err) {
    handleError(res, err);
  }
}

export async function bulkEnrollStudentsHandler(req, res) {
  try {
    const result = await bulkEnrollStudentsInSeries(
      req.params.seriesId,
      req.body || {},
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...result });
  } catch (err) {
    handleError(res, err);
  }
}

export async function listSeriesEnrollmentsHandler(req, res) {
  try {
    const enrollments = await listSeriesEnrollments(req.params.seriesId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, enrollments });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getSeriesAnalyticsHandler(req, res) {
  try {
    const analytics = await getSeriesAnalytics(req.params.seriesId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, analytics });
  } catch (err) {
    handleError(res, err);
  }
}

// Student handlers
export async function getStudentTestSeriesDashboardHandler(req, res) {
  try {
    const data = await getStudentTestSeriesDashboard(req.query || {}, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function getStudentTestSeriesDetailHandler(req, res) {
  try {
    const data = await getStudentTestSeriesDetail(req.params.seriesId, actorFromReq(req));
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}

export async function startSeriesTestHandler(req, res) {
  try {
    const data = await startSeriesTest(
      req.params.seriesId,
      req.params.testItemId,
      actorFromReq(req),
    );
    res.status(StatusCodes.OK).json({ success: true, ...data });
  } catch (err) {
    handleError(res, err);
  }
}
