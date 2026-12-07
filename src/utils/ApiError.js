/**
 * Error with an HTTP status. Throw it anywhere (services, middleware);
 * the global error handler turns it into a JSON response.
 *
 *   throw ApiError.notFound('User not found');
 *   throw new ApiError(400, 'Something specific', { code: 'MY_CODE', errors: [...] });
 */
export class ApiError extends Error {
  constructor(statusCode, message, { code, errors } = {}) {
    super(message);
    this.name = 'ApiError';
    this.statusCode = statusCode;
    this.code = code ?? defaultCode(statusCode);
    this.errors = errors;
    // Expected errors (bad input, not found...) vs programming bugs.
    this.isOperational = true;
  }

  static badRequest(message = 'Bad request', options) {
    return new ApiError(400, message, options);
  }

  static unauthorized(message = 'Authentication required', options) {
    return new ApiError(401, message, options);
  }

  static forbidden(message = "You don't have permission to do that", options) {
    return new ApiError(403, message, options);
  }

  static notFound(message = 'Resource not found', options) {
    return new ApiError(404, message, options);
  }

  static conflict(message = 'Resource already exists', options) {
    return new ApiError(409, message, options);
  }

  static tooManyRequests(message = 'Too many requests, please try again later', options) {
    return new ApiError(429, message, options);
  }
}

function defaultCode(status) {
  return (
    {
      400: 'BAD_REQUEST',
      401: 'UNAUTHORIZED',
      403: 'FORBIDDEN',
      404: 'NOT_FOUND',
      409: 'CONFLICT',
      413: 'PAYLOAD_TOO_LARGE',
      422: 'VALIDATION_ERROR',
      429: 'RATE_LIMIT',
      503: 'SERVICE_UNAVAILABLE',
    }[status] ?? (status >= 500 ? 'INTERNAL_ERROR' : 'ERROR')
  );
}
