/**
 * Consistent success responses:
 *   { success: true, message, data, meta? }
 * Errors use the same envelope with success: false (see errorHandler).
 */
export const sendSuccess = (res, { data = null, message = 'OK', statusCode = 200, meta } = {}) =>
  res.status(statusCode).json({
    success: true,
    message,
    data,
    ...(meta && { meta }),
  });

export const sendCreated = (res, data, message = 'Created successfully') =>
  sendSuccess(res, { data, message, statusCode: 201 });
