export function isSrsEnvelopeRequest(req) {
  const url = String(req?.originalUrl || req?.url || "");
  return (
    url.startsWith("/api/v1/campus") ||
    String(req?.headers?.["x-api-envelope"] || "").toLowerCase() === "srs"
  );
}

export function buildPaginationMeta({ page = 1, limit = 20, total = 0 } = {}) {
  const safePage = Math.max(1, Number(page) || 1);
  const safeLimit = Math.max(1, Number(limit) || 20);
  const safeTotal = Math.max(0, Number(total) || 0);
  return {
    page: safePage,
    limit: safeLimit,
    total: safeTotal,
    total_pages: safeTotal === 0 ? 0 : Math.ceil(safeTotal / safeLimit),
  };
}

export function sendSuccess(
  res,
  { status = 200, message = "Request completed successfully", data = {}, meta = {} } = {},
) {
  return res.status(status).json({
    success: true,
    message,
    data,
    meta,
  });
}

export function srsEnvelopeMiddleware(req, res, next) {
  if (!isSrsEnvelopeRequest(req)) {
    return next();
  }

  const originalJson = res.json.bind(res);
  res.json = (body) => {
    if (res.statusCode >= 400) {
      return originalJson(body);
    }
    if (body && typeof body === "object" && typeof body.success === "boolean") {
      return originalJson(body);
    }

    if (!body || typeof body !== "object") {
      return originalJson({
        success: true,
        message: "Request completed successfully",
        data: body ?? null,
        meta: {},
      });
    }

    const { msg, message, meta, pagination, ...rest } = body;
    const resolvedMessage = message || msg || "Request completed successfully";
    const resolvedMeta = meta && typeof meta === "object" ? { ...meta } : {};
    if (pagination && typeof pagination === "object") {
      resolvedMeta.pagination = buildPaginationMeta(pagination);
    } else if (
      typeof body.page === "number" &&
      typeof body.limit === "number" &&
      typeof body.total === "number"
    ) {
      resolvedMeta.pagination = buildPaginationMeta({
        page: body.page,
        limit: body.limit,
        total: body.total,
      });
    }

    const dataKeys = Object.keys(rest);
    const resolvedData =
      dataKeys.length === 1 && "data" in rest ? rest.data : rest;

    return originalJson({
      success: true,
      message: resolvedMessage,
      data: resolvedData,
      meta: resolvedMeta,
    });
  };

  return next();
}
