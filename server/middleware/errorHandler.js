export class ApiError extends Error {
  constructor(status, message, details = null) {
    super(message);
    this.status = status;
    this.details = details;
  }
}

export function notFound(req, res) {
  res.status(404).json({
    error: `Route not found: ${req.method} ${req.originalUrl}`,
  });
}

export function errorHandler(err, _req, res, _next) {
  if (err?.name === 'ZodError') {
    return res.status(400).json({
      error: 'Validation failed',
      details: err.flatten ? err.flatten().fieldErrors : err.errors,
    });
  }

  if (err?.code === 'LIMIT_FILE_SIZE') {
    return res.status(413).json({
      error: 'Uploaded file exceeds the 10 MB limit.',
    });
  }

  if (err?.name === 'MulterError') {
    return res.status(400).json({
      error: err.message || 'Invalid file upload request.',
    });
  }

  const status = err?.status || 500;
  const message = status >= 500 ? 'Internal server error' : err.message;

  if (status >= 500) {
    console.error('[API Error]', err);
  }

  return res.status(status).json({
    error: message,
    ...(err?.details ? { details: err.details } : {}),
  });
}