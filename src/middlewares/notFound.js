import { ApiError } from '../utils/ApiError.js';

/** Any request no route matched. */
export const notFound = (req, res, next) => {
  next(ApiError.notFound(`Route not found: ${req.method} ${req.originalUrl}`));
};
